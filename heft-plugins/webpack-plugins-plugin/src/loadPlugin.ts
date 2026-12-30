import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import * as path from 'node:path';
import { pathToFileURL } from 'node:url';
import { resolve as resolveImport } from 'import-meta-resolve';

type PluginConstructor = new (...args: unknown[]) => unknown;
type AnyFunction = (...args: unknown[]) => unknown;

/** Creates one webpack plugin. */
export type PluginFactory = AnyFunction;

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
  if (!isFunction(value)) return false;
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

const isFunction = (value: unknown): value is AnyFunction => typeof value === 'function';

const isObject = (value: unknown): value is Members => (typeof value === 'object' && value !== null) || typeof value === 'function';

/** A function that creates a plugin, called with `new` if it is a class. */
function factoryOf(value: AnyFunction | PluginConstructor): PluginFactory {
  return isConstructor(value) ? (...args) => new value(...args) : (...args) => value(...args);
}

/**
 * The export called `wanted`, or without a name the one that must be meant.
 * It never calls an export to find out what it is.
 */
export function chooseExport(module: Members, wanted?: string): PluginFactory {
  // For a CommonJS package, `default` is its module.exports, and Node.js
  // finds only some of the names in it.
  const sources = [module, module.default].filter(isObject);
  const names = [...new Set(sources.flatMap((source) => Object.keys(source)))].filter(
    (name) => !['default', 'module.exports', '__esModule', '__proto__'].includes(name)
  );
  const get = (name: string): unknown => {
    if (name !== 'default') return sources.find((source) => Object.hasOwn(source, name))?.[name];
    const main = module.default;
    return typeof main === 'object' && main !== null ? (main as Members).default : main;
  };
  // An export that cannot be read is not a plugin, and does not stop the
  // search for one.
  const tryGet = (name: string): unknown => {
    try {
      return get(name);
    } catch {
      return undefined;
    }
  };
  const plugins = (): string[] => {
    // webpack warns when a deprecated export is read. Looking at all of them
    // is not using them, so the warnings would only distract.
    const before = process.noDeprecation;
    process.noDeprecation = true;
    try {
      return names.filter((name) => isPlugin(tryGet(name))).sort();
    } finally {
      process.noDeprecation = before;
    }
  };
  const allNames = (): string => `Its exports are: ${names.join(', ') || 'none'}`;

  if (wanted !== undefined) {
    const describe = (): string => {
      const found = plugins();
      return found.length > 0 ? `Its webpack plugins are: ${found.join(', ')}` : allNames();
    };
    let value: unknown;
    try {
      value = get(wanted);
    } catch (error) {
      throw new Error(`its export "${wanted}" cannot be read. ${describe()}. Correct "export". The error was: ${messageOf(error)}`);
    }
    if (isFunction(value)) return factoryOf(value);
    throw new Error(
      value === undefined
        ? `it has no export "${wanted}". ${describe()}. Correct "export"`
        : `its export "${wanted}" is not a class or a function, so it cannot be a webpack plugin. ${describe()}. Correct "export"`
    );
  }

  const main = tryGet('default');
  if (isPlugin(main)) return factoryOf(main);
  const found = plugins();
  if (found.length > 1) throw new Error(`it is not clear which export to use. Set "export" to one of: ${found.join(', ')}`);
  // With no class to see, the default export is the only one that can be
  // meant. It can be a function that returns a plugin, or a class that gets
  // its apply method when it is created.
  const value = found[0] === undefined ? main : tryGet(found[0]);
  if (isFunction(value)) return factoryOf(value);
  throw new Error(`it has no webpack plugin. ${allNames()}. Correct "package", or set "export"`);
}

/** Whether the package is in a node_modules folder that `root` can see. */
export function isInstalled(root: string, name: string): boolean {
  const folders = createRequire(path.join(root, 'package.json')).resolve.paths(name) ?? [];
  return folders.some((folder) => existsSync(path.join(folder, packageName(name), 'package.json')));
}

/** What is wrong when Node.js finds nothing for `name`. */
function notFound(root: string, name: string): string {
  const pkg = packageName(name);
  if (!isInstalled(root, name)) {
    return `it cannot be found in this project. Run "npm install --save-dev ${pkg}", or correct "package"`;
  }
  return name === pkg
    ? 'it is installed, but the file that it should load is missing. Install it again, or correct "package"'
    : `it is installed, but the package ${pkg} has no file "${name.slice(pkg.length + 1)}". Correct "package"`;
}

/**
 * Loads what creates a plugin from the package `name`.
 *
 * @param root - the folder to look from
 * @param target - the full path to use when `root` is the webpack of the build
 */
export async function loadPlugin(root: string, name: string, wanted?: string, target: string = name): Promise<PluginFactory> {
  let url: string;
  try {
    url = find(root, target);
  } catch (error) {
    if (codeOf(error) === 'MODULE_NOT_FOUND' || codeOf(error) === 'ERR_MODULE_NOT_FOUND') {
      throw new Error(
        target === name ? notFound(root, name) : 'the webpack of this build does not have it. Correct "package"'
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
