import { existsSync, readdirSync, readFileSync, realpathSync, statSync } from 'node:fs';
import * as path from 'node:path';
import { readLicense, type IPackageLicense } from './licenses.js';
import { printable } from './printable.js';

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
  /** Why it cannot be read, when it is installed. */
  problem?: string;
}

export interface IPackages {
  packages: IPackage[];
  missing: IMissing[];
  /** Peers that are not optional, and that the package manager did not install. */
  missingPeers: IMissing[];
}

/** The reason without the full path that Node.js puts in it. */
function reasonOf(error: unknown): string {
  if (!(error instanceof Error)) return String(error);
  return 'code' in error ? error.message.split(',')[0]! : error.message;
}

interface IVisited {
  folder: string;
  json: Json;
  /** From a dependency of the project to this package. */
  way: string[];
}

function readJson(root: string, folder: string): Json {
  const file = path.join(folder, 'package.json');
  try {
    const json: unknown = JSON.parse(readFileSync(file, 'utf-8').replace(/^\uFEFF/, ''));
    if (typeof json !== 'object' || json === null) throw new Error('it is not a JSON object');
    return json as Json;
  } catch (error) {
    throw new Error(printable(`Could not read ${toName(root, file)}: ${reasonOf(error)}`, 500));
  }
}

const toName = (root: string, file: string): string => path.relative(root, file).replaceAll('\\', '/');

/** Whether it names one folder, or one in a scope, and not a way to another place. */
const isName = (name: string): boolean => /^(?:@[^/\\]+\/)?[^./\\][^/\\]*$/.test(name);

/** The folder that code in `from` gets a package from, as Node.js looks it up. */
function findFolder(from: string, name: string): string | undefined {
  if (!isName(name)) return undefined;
  for (let folder = from; ; folder = path.dirname(folder)) {
    const candidate = path.join(folder, 'node_modules', name);
    // The real path, because pnpm puts a package's dependencies next to it.
    if (existsSync(path.join(candidate, 'package.json'))) return realpathSync(candidate);
    if (folder === path.dirname(folder)) return undefined;
  }
}

const keys = (value: unknown): string[] => (typeof value === 'object' && value !== null ? Object.keys(value) : []);
const strings = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string' && item !== '') : [];
const compare = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
const text = (value: unknown): string => (typeof value === 'string' ? value : '');

const isOptionalPeer = (json: Json, name: string): boolean => {
  const meta = (json.peerDependenciesMeta as Record<string, { optional?: unknown } | null> | undefined | null)?.[name];
  return meta?.optional === true;
};

/** The names of the folders in `folder` that can be packages, with scopes. */
function listFolders(folder: string): string[] {
  const list = (from: string): string[] =>
    statSync(from, { throwIfNoEntry: false })?.isDirectory() ? readdirSync(from).filter((name) => !name.startsWith('.')) : [];
  return list(folder).flatMap((name) => (name.startsWith('@') ? list(path.join(folder, name)).map((own) => `${name}/${own}`) : name));
}

/** The bundled packages that are there. `true` means all dependencies, which count anyway. */
function findBundled({ folder, json }: IVisited): string[] {
  return [...strings(json.bundleDependencies), ...strings(json.bundledDependencies)].filter(
    (name) => isName(name) && existsSync(path.join(folder, 'node_modules', name, 'package.json'))
  );
}

/**
 * The folders in the package's own `node_modules`. A package can bring one
 * in its tarball that nothing names. npm puts only what the package needs
 * there. A linked folder, and the project, also have their development
 * packages there, so those are not searched.
 */
function findInside(root: string, { folder }: IVisited): string[] {
  if (!path.relative(root, folder).split(path.sep).includes('node_modules')) return [];
  const inside = path.join(folder, 'node_modules');
  return listFolders(inside).filter((name) => existsSync(path.join(inside, name, 'package.json')));
}

/**
 * Finds what `npm install --omit=dev` installs: the dependencies of the
 * project, and everything that they need. It reads what is installed, and
 * not the lockfile, so that it is the same for each package manager.
 */
export function findPackages(projectFolder: string): IPackages {
  const root = realpathSync(projectFolder);
  const project: IVisited = { folder: root, json: readJson(root, root), way: [] };
  const seen = new Set<string>([root]);
  const packages = new Map<string, IPackage>();
  const missing = new Map<string, IMissing>();
  const missingPeers = new Map<string, IMissing>();
  const visited: IVisited[] = [project];

  /** Adds an installed package, if it is a new one. */
  const add = (found: string, wanted: string, way: string[], named: boolean): void => {
    if (seen.has(found)) return;
    let own: Json;
    try {
      own = readJson(root, found);
    } catch (error) {
      seen.add(found);
      missing.set(found, { name: wanted, neededBy: way, problem: (error as Error).message });
      return;
    }
    // Some libraries have parts in their `node_modules` with only a `type`.
    if (!named && (text(own.name) === '' || text(own.version) === '')) return;
    seen.add(found);
    const name = text(own.name) || wanted;
    const version = text(own.version);
    const license = readLicense(own);
    // npm can install the same version in several places.
    const key = JSON.stringify([name, version, license?.text]);
    if (!packages.has(key)) packages.set(key, { name, version, license, neededBy: way, folder: toName(root, found) });
    visited.push({ folder: found, json: own, way: [...way, name] });
  };

  const follow = (item: IVisited): void => {
    const { folder, json, way } = item;
    const optional = keys(json.optionalDependencies);
    // Old versions of npm copy optional dependencies to `dependencies`.
    const needed = new Set(keys(json.dependencies).filter((name) => !optional.includes(name)));
    // npm installs peers too. Some package managers leave them to the
    // project, so one that is not there does not have to be a mistake.
    const peers = keys(json.peerDependencies);
    for (const wanted of [...new Set([...needed, ...optional, ...peers, ...findBundled(item)])].sort(compare)) {
      const found = findFolder(folder, wanted);
      if (found) {
        add(found, wanted, way, true);
        continue;
      }
      const list = needed.has(wanted) ? missing : peers.includes(wanted) && !isOptionalPeer(json, wanted) ? missingPeers : undefined;
      if (list && !list.has(wanted)) list.set(wanted, { name: wanted, neededBy: way });
    }
  };

  // Level by level, and sorted, so that `neededBy` is the shortest way and
  // the same in each build. What nothing names comes only when the rest is
  // done: npm also puts the needs of a package's needs in its folder.
  for (let followed = 0, searched = 0; searched < visited.length; ) {
    while (followed < visited.length) follow(visited[followed++]!);
    for (const end = visited.length; searched < end; searched++) {
      const item = visited[searched]!;
      for (const name of findInside(root, item).sort(compare)) {
        add(realpathSync(path.join(item.folder, 'node_modules', name)), name, item.way, false);
      }
    }
  }

  return {
    packages: [...packages.values()].sort(
      (a, b) => compare(a.name, b.name) || compare(a.version, b.version) || compare(a.license?.text ?? '', b.license?.text ?? '')
    ),
    missing: [...missing.values()].sort((a, b) => compare(a.name, b.name)),
    missingPeers: [...missingPeers.values()].sort((a, b) => compare(a.name, b.name))
  };
}
