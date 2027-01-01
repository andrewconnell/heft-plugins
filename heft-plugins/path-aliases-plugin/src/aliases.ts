import { readdirSync, realpathSync, statSync } from 'node:fs';
import * as path from 'node:path';
import type * as TypeScript from 'typescript';

// Reads `paths` from a tsconfig.json, and finds the files that an import
// through an alias can mean. The webpack resolver and the Jest resolver both
// use this, so that the bundle and the tests agree.

/** Every option is described in the JSON schema, which Heft checks. */
export interface IPathAliasesPluginOptions {
  tsconfig?: string;
}

export interface ITarget {
  /**
   * With `compiled`, relative to the folder with the build's output.
   * Otherwise absolute. It can have one `*`.
   */
  file: string;
  /** The target is source code, which the build writes to another folder. */
  compiled: boolean;
}

export interface IAlias {
  /** As in tsconfig.json. It can have one `*`. */
  name: string;
  targets: ITarget[];
}

export interface IAliases {
  aliases: IAlias[];
  /** The folder with the JavaScript that webpack bundles. */
  outDir: string;
  /** Targets that do not exist, of aliases with another one that does. */
  skipped: string[];
}

export const DEFAULT_TSCONFIG: string = 'tsconfig.json';

// Without any input files, the tsconfig.json is fine for this plugin.
const NO_INPUTS: number[] = [18002, 18003];

/** The two parts around a `*`, or undefined when there is none. */
function split(pattern: string): [before: string, after: string] | undefined {
  const at = pattern.indexOf('*');
  return at < 0 ? undefined : [pattern.slice(0, at), pattern.slice(at + 1)];
}

/** The path from `folder` to `file`, or undefined when `file` is not in it. */
export function within(folder: string, file: string): string | undefined {
  const relative = path.relative(folder, file);
  return relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative) ? undefined : relative;
}

/** Whether a target points to something. With a `*`, its folder counts. */
function exists(file: string): boolean {
  const parts = split(file);
  if (parts) {
    // src/store/* needs src/store, and src/page-*/index needs src
    const folder = parts[0].endsWith(path.sep) ? parts[0] : path.dirname(parts[0]);
    return statSync(folder, { throwIfNoEntry: false })?.isDirectory() ?? false;
  }
  if (statSync(file, { throwIfNoEntry: false })) return true;
  // a file without its extension, as in an import
  const folder = path.dirname(file);
  if (!statSync(folder, { throwIfNoEntry: false })?.isDirectory()) return false;
  return readdirSync(folder).some((name) => name.startsWith(`${path.basename(file)}.`));
}

/** Reads `paths`, with everything that the file extends. Throws when they are wrong. */
export function readAliases(ts: typeof TypeScript, root: string, { tsconfig }: IPathAliasesPluginOptions): IAliases {
  const name = tsconfig ?? DEFAULT_TSCONFIG;
  const file = path.resolve(root, name);
  if (!statSync(file, { throwIfNoEntry: false })?.isFile()) {
    throw new Error(
      `The "tsconfig" option of heft-path-aliases-plugin is "${name}", and that file does not exist. The path starts at the project folder.`
    );
  }

  const text = (message: string | TypeScript.DiagnosticMessageChain): string => ts.flattenDiagnosticMessageText(message, ' ');
  const errors: TypeScript.Diagnostic[] = [];
  const parsed = ts.getParsedCommandLineOfConfigFile(
    file,
    {},
    {
      ...ts.sys,
      // the files that it includes do not matter here
      readDirectory: () => [],
      onUnRecoverableConfigFileDiagnostic: (error) => errors.push(error)
    }
  );
  errors.push(...(parsed?.errors ?? []).filter(({ code }) => !NO_INPUTS.includes(code)));
  if (!parsed || errors.length > 0) {
    throw new Error(`heft-path-aliases-plugin cannot read ${name}: ${errors.map(({ messageText }) => text(messageText)).join(' ')}`);
  }

  const { options } = parsed;
  const source = options.rootDir ?? path.join(root, 'src');
  const outDir = path.resolve(options.outDir ?? path.join(root, 'lib'));
  // TypeScript treats these folders as one. SPFx has the types of styles
  // and images in temp/, and compiles all of them to the same folder.
  const sources = [source, ...(options.rootDirs ?? [])].map((folder) => path.resolve(folder));
  const base = options.baseUrl ?? (options.pathsBasePath as string | undefined) ?? path.dirname(file);

  const aliases: IAlias[] = [];
  const skipped: string[] = [];
  const missing: string[] = [];
  for (const [alias, values] of Object.entries((options.paths ?? {}) as Record<string, unknown>)) {
    if (!Array.isArray(values) || values.length === 0 || !values.every((value) => typeof value === 'string')) {
      throw new Error(`The alias "${alias}" in ${name} must have a list with at least one path.`);
    }
    for (const one of [alias, ...values]) {
      if (one.split('*').length > 2) throw new Error(`"${one}" in "paths" of ${name} has more than one *. TypeScript allows one.`);
    }
    const targets: ITarget[] = [];
    const gone: string[] = [];
    for (const value of values) {
      const target = path.resolve(base, value);
      const inSources = sources.map((folder) => within(folder, target)).find((relative) => relative !== undefined);
      const places = inSources === undefined ? [target] : sources.map((folder) => path.join(folder, inSources));
      if (!places.some(exists)) gone.push(value);
      else targets.push(inSources === undefined ? { file: target, compiled: false } : { file: inSources, compiled: true });
    }
    if (targets.length === 0) missing.push(`"${alias}" (${gone.join(', ')})`);
    else {
      skipped.push(...gone.map((value) => `${value} of "${alias}"`));
      aliases.push({ name: alias, targets });
    }
  }
  if (missing.length > 0) {
    const one = missing.length === 1;
    throw new Error(
      `${one ? 'An alias' : `${missing.length} aliases`} in "paths" of ${name} ${one ? 'points' : 'point'} to a folder or file that does not exist: ` +
        `${missing.join(', ')}. Correct the path, which starts at ${within(root, base) || (base === root ? 'the project folder' : base)}, or remove the alias.`
    );
  }
  return { aliases, outDir, skipped };
}

/**
 * The absolute paths that a request can mean, in the order to try them, or
 * none when no alias matches. The rules are those of TypeScript: an alias
 * without a `*` first, and then the longest text before the `*`.
 */
export function findTargets(aliases: IAlias[], request: string, outDir: string): string[] {
  if (/^\.\.?(?:[\\/]|$)/.test(request)) return [];
  let match = aliases.find(({ name }) => name === request);
  let star = '';
  let longest = -1;
  if (!match) {
    for (const alias of aliases) {
      const parts = split(alias.name);
      if (!parts) continue;
      const [before, after] = parts;
      if (before.length <= longest || request.length < before.length + after.length) continue;
      if (!request.startsWith(before) || !request.endsWith(after)) continue;
      match = alias;
      longest = before.length;
      star = request.slice(before.length, request.length - after.length);
    }
  }
  return (match?.targets ?? []).flatMap(({ file, compiled }) => {
    // not String.replace, because $ has a meaning in its second argument
    const target = split(file)?.join(star) ?? file;
    // only types, so the code comes from somewhere else
    if (/\.d\.[cm]?ts$/.test(target)) return [];
    // resolve() also removes a slash at the end, which confuses webpack
    return [compiled ? path.resolve(outDir, target.replace(/\.(?:tsx?|([cm])ts)$/, (_extension, kind: string = '') => `.${kind}js`)) : path.resolve(target)];
  });
}

const realPaths = new Map<string, string>();

/** The path without symlinks, also of a folder that does not exist yet. */
function realPath(folder: string): string {
  let real = realPaths.get(folder);
  if (real === undefined) {
    try {
      real = realpathSync.native(folder);
    } catch {
      const parent = path.dirname(folder);
      return parent === folder ? folder : path.join(realPath(parent), path.basename(folder));
    }
    realPaths.set(folder, real);
  }
  return real;
}

/**
 * Whether the files of a folder belong to a package and not to the project,
 * so that they have no aliases. A package that is linked from another
 * folder, as `npm link` does, has a path without node_modules. Everything
 * outside the project is therefore a package. The project can have a symlink
 * in its own path, and `output`, the folder with its compiled code, can be a
 * symlink to another place.
 */
export function isInstalled(root: string, folder: string, output: string): boolean {
  const real = realPath(folder);
  return [root, output].every((own) => {
    const relative = within(realPath(own), real);
    return relative === undefined || relative.split(path.sep).includes('node_modules');
  });
}
