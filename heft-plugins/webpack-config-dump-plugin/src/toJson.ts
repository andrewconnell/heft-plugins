import { types } from 'node:util';
import { createCleaner, HIDDEN, holdsValues, isSecretName } from './secrets.js';

// Names that the project gives to its bundles and aliases. They say
// nothing about the value, which is a path.
const CHOSEN_NAMES: RegExp = /^\$(\[\d+\])?\.(entry|(.+\.)?resolve\.alias)$/;

/** The name of a value's class, or undefined for a plain object. */
function className(value: object): string | undefined {
  const prototype = Object.getPrototypeOf(value) as object | null;
  if (prototype === null) return undefined;
  const name: unknown = (prototype.constructor as { name?: unknown } | undefined)?.name;
  if (name === 'Object') return undefined;
  return typeof name === 'string' && name ? name : 'anonymous class';
}

/** Whether this is NODE_ENV with a value that everybody knows. */
function isKnownMode(name: string, value: unknown): boolean {
  return /(^|\.)NODE_ENV$/.test(name) && typeof value === 'string' && /^(["']?)(development|production)\1$/.test(value);
}

/** The settings that say what `value` is, in `{ key: 'Authorization', value: '…' }`. */
function findLabels(properties: Record<string, PropertyDescriptor>): Map<string, string> {
  const labels = new Map<string, string>();
  if (!Object.hasOwn(properties, 'value')) return labels;
  for (const setting of ['key', 'name']) {
    const text: unknown = Object.hasOwn(properties, setting) ? properties[setting]?.value : undefined;
    if (typeof text === 'string') labels.set(setting, text);
  }
  return labels;
}

/**
 * Returns a webpack config as JSON that a person can read. What JSON does
 * not have becomes text in square brackets. Values that can be secrets are
 * hidden: see README.md.
 */
export function toJson(config: unknown, env: NodeJS.ProcessEnv = process.env): string {
  const clean = createCleaner(env);
  // Every object that is reached through a hidden setting. The same object
  // can also be somewhere else, and there it is hidden too.
  const hiddenObjects = new Set<object>();
  let paths = new Map<object, string>();

  const writeFunction = (value: object): string => {
    const name: unknown = Object.getOwnPropertyDescriptor(value, 'name')?.value;
    const kind = /^class\b/.test(Function.prototype.toString.call(value)) ? 'class' : 'function';
    return typeof name === 'string' && name ? `[${kind} ${clean(name)}]` : `[${kind}]`;
  };

  const writeRegExp = (value: RegExp): string => {
    // A secret in a regular expression can have a \ before each sign.
    const unescaped = String(value).replaceAll('\\', '');
    return clean(unescaped) === unescaped ? String(value) : HIDDEN;
  };

  const writeObject = (value: object, path: string, inInstance: boolean, hideHere: boolean): unknown => {
    const hide = hideHere || hiddenObjects.has(value);
    if (types.isRegExp(value)) return hide ? HIDDEN : writeRegExp(value);
    if (types.isDate(value)) {
      if (hide) return HIDDEN;
      return Number.isNaN(value.getTime()) ? '[Date invalid]' : `[Date ${value.toISOString()}]`;
    }
    // new String('…') would become one setting for each letter
    if (types.isBoxedPrimitive(value)) return write(value.valueOf(), path, inInstance, hide);
    const name = className(value);
    if (ArrayBuffer.isView(value)) return `[${name}, ${value.byteLength} bytes]`;

    const isList = Array.isArray(value);
    const isCollection = isList || types.isMap(value) || types.isSet(value);
    const isInstance = !isCollection && name !== undefined;
    // What a plugin works with, such as a logger, is not a setting.
    if (isInstance && inInstance) return `[${clean(name)}]`;

    const known = paths.get(value);
    const isNewlyHidden = hide && !hiddenObjects.has(value);
    if (hide) hiddenObjects.add(value);
    if (known !== undefined && !isNewlyHidden) return `[see ${known}]`;
    paths.set(value, path);

    const inside = inInstance || isInstance;
    const writeList = (items: unknown[], at: string): unknown[] =>
      items.map((item, index) => write(item, `${at}[${index}]`, inside, hide));
    if (isList) return writeList(value, path);
    if (types.isSet(value)) return { $class: 'Set', values: writeList([...value], `${path}.values`) };

    // Without a prototype, so that a key can have any name.
    const result = Object.create(null) as Record<string, unknown>;
    const add = (key: string, item: unknown, hideItem: boolean): void => {
      const base = clean(key);
      let text = base;
      for (let count = 2; text in result; count++) text = `${base} #${count}`;
      const at = /^[\w$]+$/.test(text) ? `${path}.${text}` : `${path}[${JSON.stringify(text)}]`;
      result[text] = write(item, at, inside, hideItem);
    };

    const isHidden = (key: string, item: unknown): boolean => (hide || holdsValues(key) || isSecretName(key)) && !isKnownMode(key, item);
    if (types.isMap(value)) {
      const entries = [...value];
      result['$class'] = 'Map';
      if (entries.every(([key]) => typeof key === 'string')) {
        for (const [key, item] of entries as [string, unknown][]) add(key, item, isHidden(key, item));
      } else {
        result['entries'] = entries.map(([key, item], index) => {
          const at = `${path}.entries[${index}]`;
          const hideItem = hide || (typeof key === 'string' && isHidden(key, item));
          return [write(key, `${at}[0]`, true, hide), write(item, `${at}[1]`, inside, hideItem)];
        });
      }
      return result;
    }

    if (isInstance) result['$class'] = clean(name);
    const properties = Object.getOwnPropertyDescriptors(value) as Record<string, PropertyDescriptor>;
    const labels = findLabels(properties);
    const isLabelSecret = [...labels.values()].some(isSecretName);
    const hasChosenNames = CHOSEN_NAMES.test(path);
    for (const [key, property] of Object.entries(properties)) {
      if (!property.enumerable) continue;
      const item: unknown = property.value;
      if (property.get || property.set) add(key, '[getter]', false);
      // The names of modules, in a setting that DefinePlugin has too.
      else if (hasChosenNames || labels.has(key) || (name === 'ProvidePlugin' && key === 'definitions')) add(key, item, hide);
      else if (labels.size > 0 && key === 'value') add(key, item, hide || isLabelSecret);
      else add(key, item, isHidden(key, item));
    }
    return result;
  };

  const write = (value: unknown, path: string, inInstance: boolean, hide: boolean): unknown => {
    switch (typeof value) {
      case 'string':
        return hide ? HIDDEN : clean(value);
      case 'number':
      case 'bigint': {
        // A variable that holds a secret can become a number.
        const text = String(value);
        if (hide || clean(text) !== text) return HIDDEN;
        if (typeof value === 'bigint') return `[BigInt ${text}]`;
        return Number.isFinite(value) ? value : `[${text}]`;
      }
      case 'symbol':
        return hide ? HIDDEN : `[${clean(String(value))}]`;
      case 'undefined':
        return '[undefined]';
      case 'function':
      case 'object':
        try {
          if (typeof value === 'function') return writeFunction(value);
          return value && writeObject(value, path, inInstance, hide);
        } catch {
          // Such as a proxy that throws. One value must not cost the file.
          return '[unreadable]';
        }
      default:
        return value;
    }
  };

  // The first round finds the hidden objects, which can come late in the
  // config. The second one knows them, wherever they are.
  write(config, '$', false, false);
  paths = new Map();
  return `${JSON.stringify(write(config, '$', false, false), null, 2)}\n`;
}
