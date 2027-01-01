import { existsSync, readdirSync, readFileSync, realpathSync } from 'node:fs';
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
  /** Peers that are not optional, and that the package manager did not install. */
  missingPeers: IMissing[];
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
    existsSync(from) ? readdirSync(from).filter((name) => !name.startsWith('.')) : [];
  return list(folder).flatMap((name) => (name.startsWith('@') ? list(path.join(folder, name)).map((own) => `${name}/${own}`) : name));
}

/**
 * The packages in the package's own `node_modules`, which it can bring in
 * its tarball without a word in `dependencies`. npm puts only what the
 * package needs there. A linked folder has its development packages there,
 * so for one of those, and for the project, only the named ones count.
 */
function findInside(root: string, folder: string, json: Json): string[] {
  const inside = path.join(folder, 'node_modules');
  // `true` means all dependencies, which count anyway.
  const named = [...strings(json.bundleDependencies), ...strings(json.bundledDependencies)].filter((name) =>
    existsSync(path.join(inside, name, 'package.json'))
  );
  if (!path.relative(root, folder).split(path.sep).includes('node_modules')) return named;
  const others = listFolders(inside).filter((name) => {
    if (!existsSync(path.join(inside, name, 'package.json'))) return false;
    // Some libraries have parts there with only a `type`.
    const own = readJson(root, path.join(inside, name));
    return text(own.name) !== '' && text(own.version) !== '';
  });
  return [...named, ...others];
}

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
  const missingPeers = new Map<string, IMissing>();

  // Level by level, and sorted, so that `neededBy` is the shortest way and
  // the same in each build.
  const queue: { folder: string; json: Json; way: string[] }[] = [{ folder: root, json: readJson(root, root), way: [] }];
  for (const { folder, json, way } of queue) {
    const optional = keys(json.optionalDependencies);
    // Old versions of npm copy optional dependencies to `dependencies`.
    const needed = new Set(keys(json.dependencies).filter((name) => !optional.includes(name)));
    // npm installs peers too. Some package managers leave them to the
    // project, so one that is not there does not have to be a mistake.
    const peers = keys(json.peerDependencies);
    const all = new Set([...needed, ...optional, ...peers, ...findInside(root, folder, json)]);
    for (const wanted of [...all].sort(compare)) {
      const found = findFolder(folder, wanted);
      if (!found) {
        const list = needed.has(wanted) ? missing : peers.includes(wanted) && !isOptionalPeer(json, wanted) ? missingPeers : undefined;
        if (list && !list.has(wanted)) list.set(wanted, { name: wanted, neededBy: way });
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
    missing: [...missing.values()].sort((a, b) => compare(a.name, b.name)),
    missingPeers: [...missingPeers.values()].sort((a, b) => compare(a.name, b.name))
  };
}
