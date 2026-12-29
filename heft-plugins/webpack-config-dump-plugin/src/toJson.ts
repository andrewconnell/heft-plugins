import { types } from 'node:util';

const HIDDEN: string = '[hidden]';

// Names of settings and variables whose value is a secret.
const SECRET_NAME: RegExp =
  /pass(word|phrase|wd)|pwd|secret|token|credential|(api|access|account|private|shared|encryption|signing)[-_]?key|connection[-_]?string|authorization|cookie|certificate|^(auth|ca|cert|key|pass|pat|pfx|sas|sig)$/i;
const SECRET_VARIABLE: RegExp = /(^|_)(auth|cert|key|pass|pat|pfx|pw|sas|sig)(_|$)/i;

// The shell's current folder. Its name looks like "password".
const NOT_SECRET: string[] = ['PWD', 'OLDPWD'];

// Settings whose values end up in the bundle, or come from the
// environment. Those are DefinePlugin's `definitions` and
// EnvironmentPlugin's `defaultValues`.
const VALUES: RegExp = /^(definitions|defaultValues|env|process\.env)$/;

// Secrets that are part of a longer text.
const SECRET_TEXT: [RegExp, string][] = [
  [/-----BEGIN [^-]*PRIVATE KEY-----[\s\S]*/g, HIDDEN],
  // https://user:password@host
  [/(\/\/)[^\s/?#@]+@/g, `$1${HIDDEN}@`],
  [/\b(Bearer|Basic)\s+[\w.~+/=-]+/gi, `$1 ${HIDDEN}`],
  // ?sig=…, AccountKey=… and "token": "…"
  [
    /((?:password|passwd|pwd|secret|token|(?:api|access|account|private)[-_]?key|\bsig)[\w-]*\\*["']?\s*[:=]\s*\\*["']?)[^\s&;,"'\\}]+/gi,
    `$1${HIDDEN}`
  ]
];

// A shorter value, such as "true", would hide ordinary text.
const SHORTEST_SECRET: number = 6;

/** The values of the variables that hold secrets, longest first. */
function findSecrets(env: NodeJS.ProcessEnv): string[] {
  const isSecret = (name: string): boolean =>
    !NOT_SECRET.includes(name) && (SECRET_NAME.test(name) || SECRET_VARIABLE.test(name));
  return Object.entries(env)
    .filter(([name, value = '']) => value.length >= SHORTEST_SECRET && isSecret(name))
    .flatMap(([, value = '']) => [value, JSON.stringify(value).slice(1, -1), encodeURIComponent(value)])
    .sort((a, b) => b.length - a.length);
}

/** The name of a value's class, or undefined for a plain object. */
function className(value: object): string | undefined {
  const prototype = Object.getPrototypeOf(value) as object | null;
  if (prototype === null) return undefined;
  const name: unknown = (prototype.constructor as { name?: unknown } | undefined)?.name;
  if (name === 'Object') return undefined;
  return typeof name === 'string' && name ? name : 'anonymous class';
}

/**
 * Returns a webpack config as JSON that a person can read. What JSON does
 * not have becomes text in square brackets. Values that can be secrets are
 * hidden: see README.md.
 */
export function toJson(config: unknown, env: NodeJS.ProcessEnv = process.env): string {
  const secrets = findSecrets(env);
  // Every object that is reached through a hidden setting. The same object
  // can also be somewhere else, and there it is hidden too.
  const hiddenObjects = new Set<object>();
  let paths = new Map<object, string>();

  const clean = (text: string): string => {
    let result = text;
    for (const secret of secrets) result = result.replaceAll(secret, HIDDEN);
    for (const [pattern, replacement] of SECRET_TEXT) result = result.replace(pattern, replacement);
    return result;
  };

  const writeFunction = (value: object): string => {
    const name: unknown = Object.getOwnPropertyDescriptor(value, 'name')?.value;
    const kind = /^class\b/.test(Function.prototype.toString.call(value)) ? 'class' : 'function';
    return typeof name === 'string' && name ? `[${kind} ${clean(name)}]` : `[${kind}]`;
  };

  const writeObject = (value: object, path: string, inInstance: boolean, hideHere: boolean): unknown => {
    const hide = hideHere || hiddenObjects.has(value);
    if (types.isRegExp(value)) return hide ? HIDDEN : clean(String(value));
    if (types.isDate(value)) return Number.isNaN(value.getTime()) ? '[Date invalid]' : `[Date ${value.toISOString()}]`;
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
    if (isList) return value.length === 0 ? [] : writeList(value, path);
    if (types.isSet(value)) return { $class: 'Set', values: writeList([...value], `${path}.values`) };

    // Without a prototype, so that a key can have any name.
    const result = Object.create(null) as Record<string, unknown>;
    const add = (key: string, item: unknown): void => {
      const text = clean(key);
      const at = /^[\w$]+$/.test(text) ? `${path}.${text}` : `${path}[${JSON.stringify(text)}]`;
      result[text] = write(item, at, inside, hide || SECRET_NAME.test(key) || VALUES.test(key));
    };
    if (types.isMap(value)) {
      result['$class'] = 'Map';
      [...value].forEach(([key, item], index) => {
        const label = typeof key === 'string' ? key : `#${index} ${String(write(key, `${path}#${index}`, true, hide))}`;
        add(label, item);
      });
      return result;
    }
    if (isInstance) result['$class'] = clean(name);
    for (const [key, property] of Object.entries(Object.getOwnPropertyDescriptors(value))) {
      if (!property.enumerable) continue;
      if (property.get || property.set) result[clean(key)] = '[getter]';
      else add(key, property.value);
    }
    return result;
  };

  const write = (value: unknown, path: string, inInstance: boolean, hide: boolean): unknown => {
    switch (typeof value) {
      case 'string':
        return hide ? HIDDEN : clean(value);
      case 'number':
        if (hide) return HIDDEN;
        return Number.isFinite(value) ? value : `[${value}]`;
      case 'bigint':
        return hide ? HIDDEN : `[BigInt ${value}]`;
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
