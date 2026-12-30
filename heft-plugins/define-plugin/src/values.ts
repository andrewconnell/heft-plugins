import { readFileSync } from 'node:fs';
import * as path from 'node:path';
import { parseEnv } from 'node:util';

/** Every option is described in the JSON schema, which Heft checks. */
export interface IDefinePluginOptions {
  prefix?: string;
  map?: Record<string, string>;
  envFile?: string;
  required?: string[];
}

export interface IValues {
  /** The names that the code can use. `undefined` is a mapped variable that is not set. */
  values: Map<string, string | undefined>;
  /**
   * Names in `values` that only the env file has. Never print them: Node.js
   * takes everything before the first "=" of a line for the name, so after
   * a typing mistake such a name can be a part of a value.
   */
  fileOnly: Set<string>;
  /** Variables of the environment with the prefix, whose names code cannot have. */
  unusable: string[];
  /** How many such names only the env file has. */
  unusableInFile: number;
}

export const DEFAULT_PREFIX: string = 'WEBPACK__';

const IDENTIFIER: RegExp = /^[A-Za-z_$][A-Za-z0-9_$]*$/;

/** Messages that this throws never have a value or a line of the file. */
function readEnvFile(root: string, envFile: string): NodeJS.Dict<string> {
  const option = `The "envFile" option of heft-define-plugin is "${envFile}"`;
  let bytes: Buffer;
  try {
    bytes = readFileSync(path.resolve(root, envFile));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      throw new Error(`${option}, and that file does not exist. Create it, or correct the path. An empty file is fine.`);
    }
    throw new Error(`${option}, and that file cannot be read (${(error as NodeJS.ErrnoException).code}).`);
  }
  let text: string;
  try {
    // Without a byte order mark, which would become part of the first name.
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    throw new Error(`${option}, and that file is not UTF-8 text. Save it as UTF-8.`);
  }
  return parseEnv(text);
}

/** Lists names for a message, and only counts the ones that must not be printed. */
export function listNames(names: string[], fileOnly: Set<string>, envFile: string | undefined): string {
  const list = names.filter((name) => !fileOnly.has(name));
  const count = names.length - list.length;
  if (count > 0) list.push(`${count}${list.length > 0 ? ' more' : ''} ${count === 1 ? 'name' : 'names'} that only ${envFile} has`);
  return list.join(', ');
}

/** Reads the variables that the options ask for. */
export function readValues(root: string, options: IDefinePluginOptions): IValues {
  const { prefix = DEFAULT_PREFIX, map = {}, envFile, required = [] } = options;
  // Not in the schema, because Heft's message would not show the name.
  const invalid = Object.keys(map).filter((name) => !name.split('.').every((part) => IDENTIFIER.test(part)));
  if (invalid.length > 0) {
    throw new Error(
      `The "map" option of heft-define-plugin has names that code cannot use: ${invalid.join(', ')}. ` +
        'Use letters, digits, _ and $, and dots between names. The name in the code comes first, and the variable second.'
    );
  }
  const file = envFile === undefined ? {} : readEnvFile(root, envFile);
  // hasOwn, because "constructor" is not a variable.
  const read = (name: string): string | undefined =>
    Object.hasOwn(process.env, name) ? process.env[name] : Object.hasOwn(file, name) ? file[name] : undefined;

  const mapped = new Set(Object.values(map));
  // A name in "map" that has another variable hides the one with the prefix.
  const isGivenByPrefix = (name: string): boolean =>
    name.startsWith(prefix) && IDENTIFIER.test(name) && !Object.hasOwn(map, name);
  const unreachable = required.filter((name) => !mapped.has(name) && !isGivenByPrefix(name));
  if (unreachable.length > 0) {
    throw new Error(
      `The "required" option of heft-define-plugin has names that the code would not get: ${unreachable.join(', ')}. ` +
        `A required variable is one of the variables in "map", or starts with "${prefix}", has only letters, digits, _ and $, and is not a name that "map" gives to another variable.`
    );
  }
  const missing = required.filter((name) => !read(name));
  if (missing.length > 0) {
    throw new Error(
      `The "required" option of heft-define-plugin has variables that are not set, or are empty: ${missing.join(', ')}. ` +
        `Set them in the environment${envFile === undefined ? '' : ` or in ${envFile}`}.`
    );
  }

  // Windows finds a variable whatever its case, but lists it only once, so
  // the required names are added as the code writes them.
  const prefixed = [...new Set([...Object.keys(process.env), ...Object.keys(file), ...required])]
    .filter((name) => name.startsWith(prefix))
    .sort();
  const values: IValues['values'] = new Map();
  for (const name of prefixed) if (IDENTIFIER.test(name)) values.set(name, read(name));
  for (const [name, variable] of Object.entries(map)) values.set(name, read(variable));

  // The environment and the options have real names. The file may not.
  const isKnown = (name: string): boolean =>
    Object.hasOwn(process.env, name) || Object.hasOwn(map, name) || mapped.has(name) || required.includes(name);
  const unusable = prefixed.filter((name) => !IDENTIFIER.test(name) && !mapped.has(name));
  return {
    values,
    fileOnly: new Set([...values.keys()].filter((name) => !isKnown(name))),
    unusable: unusable.filter(isKnown),
    unusableInFile: unusable.filter((name) => !isKnown(name)).length
  };
}
