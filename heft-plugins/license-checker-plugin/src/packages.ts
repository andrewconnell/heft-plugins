import { existsSync, readFileSync, realpathSync } from 'node:fs';
import * as path from 'node:path';
import { readLicense, type IPackageLicense } from './licenses.js';

type Json = Record<string, unknown>;

export interface IPackage {
  /** From its own package.json, so not the alias that a project gave it. */
  name: string;
  version: string;
  license: IPackageLicense | undefined;
  /** The shortest way to it, from a dependency of the project. Empty for one of those. */
  neededBy: string[];
  /** Where it is, relative to the project. Not for the report. */
  folder: string;
}

export interface IMissing {
  name: string;
  neededBy: string[];
}

export interface IPackages {
  packages: IPackage[];
  missing: IMissing[];
}

function readJson(root: string, folder: string): Json {
  const file = path.join(folder, 'package.json');
  try {
    const json: unknown = JSON.parse(readFileSync(file, 'utf-8').replace(/^\uFEFF/, ''));
    if (typeof json !== 'object' || json === null) throw new Error('it is not a JSON object');
    return json as Json;
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new Error(`Could not read ${toName(root, file)}: ${reason}. If it is in node_modules, install the packages again.`);
  }
}

const toName = (root: string, file: string): string => path.relative(root, file).replaceAll('\\', '/');

/** The folder that code in `from` gets a package from, as Node.js looks it up. */
function findFolder(from: string, name: string): string | undefined {
  for (let folder = from; ; folder = path.dirname(folder)) {
    const candidate = path.join(folder, 'node_modules', name);
    // The real path, because pnpm puts a package's dependencies next to it.
    if (existsSync(path.join(candidate, 'package.json'))) return realpathSync(candidate);
    if (folder === path.dirname(folder)) return undefined;
  }
}

const keys = (value: unknown): string[] => (typeof value === 'object' && value !== null ? Object.keys(value) : []);
const compare = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
const text = (value: unknown): string => (typeof value === 'string' ? value : '');

/**
 * Finds what `npm install --omit=dev` installs: the dependencies of the
 * project, and everything that they need. It reads what is installed, and
 * not the lockfile, so that it is the same for each package manager.
 */
export function findPackages(projectFolder: string): IPackages {
  const root = realpathSync(projectFolder);
  const seen = new Set<string>([root]);
  const packages = new Map<string, IPackage>();
  const missing = new Map<string, IMissing>();

  // Level by level, and sorted, so that `neededBy` is the shortest way and
  // the same in each build.
  const queue: { folder: string; json: Json; way: string[] }[] = [{ folder: root, json: readJson(root, root), way: [] }];
  for (const { folder, json, way } of queue) {
    const optional = keys(json.optionalDependencies);
    // Old versions of npm copy optional dependencies to `dependencies`.
    const needed = new Set(keys(json.dependencies).filter((name) => !optional.includes(name)));
    // npm installs peers too. One that is not there is not a mistake: it
    // can be optional, and some package managers leave it to the project.
    const all = new Set([...needed, ...optional, ...keys(json.peerDependencies)]);
    for (const wanted of [...all].sort(compare)) {
      const found = findFolder(folder, wanted);
      if (!found) {
        if (needed.has(wanted) && !missing.has(wanted)) missing.set(wanted, { name: wanted, neededBy: way });
        continue;
      }
      if (seen.has(found)) continue;
      seen.add(found);
      const own = readJson(root, found);
      const name = text(own.name) || wanted;
      const version = text(own.version);
      const license = readLicense(own);
      // npm can install the same version in several places.
      const key = JSON.stringify([name, version, license?.text]);
      if (!packages.has(key)) packages.set(key, { name, version, license, neededBy: way, folder: toName(root, found) });
      queue.push({ folder: found, json: own, way: [...way, name] });
    }
  }

  return {
    packages: [...packages.values()].sort(
      (a, b) => compare(a.name, b.name) || compare(a.version, b.version) || compare(a.license?.text ?? '', b.license?.text ?? '')
    ),
    missing: [...missing.values()].sort((a, b) => compare(a.name, b.name))
  };
}
