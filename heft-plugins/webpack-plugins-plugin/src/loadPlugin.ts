import { createRequire } from 'node:module';
import * as path from 'node:path';
import { pathToFileURL } from 'node:url';
import { resolve as resolveImport } from 'import-meta-resolve';

export type PluginConstructor = new (...args: unknown[]) => unknown;

type Members = Record<string, unknown>;

/** The message of whatever a package threw, which can be any value. */
export function messageOf(error: unknown): string {
  const message = (error as { message?: unknown } | null | undefined)?.message;
  return typeof message === 'string' ? message : String(error);
}

const codeOf = (error: unknown): unknown => (error as { code?: unknown } | null | undefined)?.code;

/** `webpack` for `webpack/lib/BannerPlugin`, and `@a/b` for `@a/b/c`. */
export function packageName(name: string): string {
  return name.split('/', name.startsWith('@') ? 2 : 1).join('/');
}

/**
 * Finds a package as code in `root` would, and returns what `import()` takes.
 * `name` can be a full path.
 */
function find(root: string, name: string): string {
  const from = path.join(root, 'package.json');
  let file: string;
  try {
    // The way that webpack configs have always done it. It also finds
    // files without an extension.
    file = createRequire(from).resolve(name);
  } catch (error) {
    // Installed, and only for import: an ESM-only package.
    if (codeOf(error) !== 'ERR_PACKAGE_PATH_NOT_EXPORTED') throw error;
    return resolveImport(name, pathToFileURL(from).href);
  }
  // A module of Node.js itself has no path.
  return path.isAbsolute(file) ? pathToFileURL(file).href : file;
}

function isConstructor(value: unknown): value is PluginConstructor {
  if (typeof value !== 'function') return false;
  try {
    // Checks `value` without calling it.
    Reflect.construct(Object, [], value);
    return true;
  } catch {
    return false;
  }
}

/** A class with an `apply` method, which is what webpack calls. */
function isPlugin(value: unknown): value is PluginConstructor {
  return isConstructor(value) && typeof (value.prototype as { apply?: unknown } | undefined)?.apply === 'function';
}

const isObject = (value: unknown): value is Members => (typeof value === 'object' && value !== null) || typeof value === 'function';

/** The export called `wanted`, or without a name the one that must be meant. */
export function chooseExport(module: Members, wanted?: string): PluginConstructor {
  // For a CommonJS package, `default` is its module.exports, and Node.js
  // finds only some of the names in it.
  const sources = [module, module.default].filter(isObject);
  let main = module.default;
  if (typeof main === 'object' && main !== null) main = (main as Members).default;

  const names = [...new Set(sources.flatMap((source) => Object.keys(source)))].filter(
    (name) => !['default', 'module.exports', '__esModule', '__proto__'].includes(name)
  );
  const get = (name: string): unknown => sources.find((source) => Object.hasOwn(source, name))?.[name];
  const plugins = (): string[] => {
    // webpack warns when a deprecated export is read. Looking at all of them
    // is not using them, so the warnings would only distract.
    const before = process.noDeprecation;
    process.noDeprecation = true;
    try {
      return names.filter((name) => isPlugin(get(name))).sort();
    } finally {
      process.noDeprecation = before;
    }
  };

  if (wanted !== undefined) {
    const value = wanted === 'default' ? main : get(wanted);
    if (isConstructor(value)) return value;
    const found = plugins();
    const has = found.length > 0 ? `Its webpack plugins are: ${found.join(', ')}` : `Its exports are: ${names.join(', ') || 'none'}`;
    throw new Error(
      value === undefined
        ? `it has no export "${wanted}". ${has}. Correct "export"`
        : `its export "${wanted}" is not a class, so it cannot be a webpack plugin. ${has}. Correct "export"`
    );
  }

  if (isPlugin(main)) return main;
  const [first, ...others] = plugins();
  if (first === undefined) {
    // Some classes get their apply method only when they are created.
    if (isConstructor(main)) return main;
    throw new Error(`it has no webpack plugin. Its exports are: ${names.join(', ') || 'none'}. Correct "package", or set "export"`);
  }
  if (others.length === 0 && !isConstructor(main)) return get(first) as PluginConstructor;
  throw new Error(`it is not clear which export to use. Set "export" to one of: ${[first, ...others].join(', ')}`);
}

/**
 * Loads a plugin's class from the package `name`.
 *
 * @param root - the folder to look from
 * @param target - the full path to use when `root` is the webpack of the build
 */
export async function loadPlugin(root: string, name: string, wanted?: string, target: string = name): Promise<PluginConstructor> {
  let url: string;
  try {
    url = find(root, target);
  } catch (error) {
    if (codeOf(error) === 'MODULE_NOT_FOUND' || codeOf(error) === 'ERR_MODULE_NOT_FOUND') {
      throw new Error(
        target === name
          ? `it cannot be found in this project. Run "npm install --save-dev ${packageName(name)}", or correct "package"`
          : 'the webpack of this build does not have it. Correct "package"'
      );
    }
    throw new Error(`it is installed, but Node.js cannot find what to load. Correct "package". The error was: ${messageOf(error)}`);
  }
  let module: Members;
  try {
    module = (await import(url)) as Members;
  } catch (error) {
    // The rest of the message is a list of files.
    const [reason] = messageOf(error).split('\n');
    throw new Error(
      `it is installed, but cannot be loaded. Check that the packages it needs are installed, and that it supports Node.js ${process.version}. The error was: ${reason}`
    );
  }
  return chooseExport(module, wanted);
}
