import { existsSync, readFileSync, realpathSync } from 'node:fs';
import * as path from 'node:path';
import semver from 'semver';
import { list, type IFinding } from './findings.js';

export const RIG: string = '@microsoft/spfx-web-build-rig';

// Microsoft releases these together, all with one version. Some packages
// have such a name and their own versions: a preview (spfx-cli), or one that
// is no longer released (sp-polyfills). Only the ones that are released
// together have SPFx's license address, since SPFx 1.16.
const SPFX_PACKAGE: RegExp = /^@microsoft\/(?:sp-.+|spfx-.+|eslint-(?:config|plugin)-spfx|decorators)$/;
const SPFX_LICENSE: string = 'https://aka.ms/spfx/license';

// SharePoint supplies these at runtime. SPFx packages list them as normal
// dependencies in some versions, and as peers in others.
const FROM_SHAREPOINT: string[] = ['react', 'react-dom'];

const COMPATIBILITY: string = 'https://learn.microsoft.com/sharepoint/dev/spfx/compatibility';

interface IPackageJson {
  version?: string;
  license?: unknown;
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
  peerDependencies?: Record<string, string>;
  engines?: { node?: string };
}

export interface IInstalled {
  name: string;
  folder: string;
  json: IPackageJson;
  version: string;
}

function readJson(file: string): IPackageJson {
  return JSON.parse(readFileSync(file, 'utf-8')) as IPackageJson;
}

/** The package that code in `from` gets, as Node.js looks it up. */
export function findInstalled(from: string, name: string): IInstalled | undefined {
  for (let folder = from; ; folder = path.dirname(folder)) {
    const candidate = path.join(folder, 'node_modules', name);
    const file = path.join(candidate, 'package.json');
    if (existsSync(file)) {
      const json = readJson(file);
      // The real path, because pnpm puts the dependencies next to it.
      return { name, folder: realpathSync(candidate), json, version: json.version ?? '' };
    }
    if (folder === path.dirname(folder)) return undefined;
  }
}

function groupBy<T>(items: T[], key: (item: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const item of items) groups.set(key(item), [...(groups.get(key(item)) ?? []), item]);
  return groups;
}

function checkSameVersion(spfx: IInstalled[]): IFinding[] {
  const groups = [...groupBy(spfx, ({ version }) => version)].sort(([, a], [, b]) => b.length - a.length);
  if (groups.length < 2) return [];
  const [[common, most], ...others] = groups as [[string, IInstalled[]], ...[string, IInstalled[]][]];
  const odd = others.map(([version, items]) => `${version} (${list(items.map(({ name }) => name))})`).join(', ');
  return [
    {
      id: 'spfx-version-mismatch',
      problem: `The SPFx packages in package.json have different versions: ${common} (${most.length} of ${spfx.length} packages), ${odd}`,
      fix: 'Give all of them the same version in package.json, and install again'
    }
  ];
}

function checkRequirements(root: string, own: string[], spfx: IInstalled[]): IFinding[] {
  const needs = spfx.flatMap(({ name: by, version, json }) => {
    const provided = Object.entries(json.dependencies ?? {}).filter(([name]) => FROM_SHAREPOINT.includes(name));
    return [...provided, ...Object.entries(json.peerDependencies ?? {})]
      // Only what the project chose. npm also puts other packages' versions
      // in the root, and then SPFx has its own version inside.
      .filter(([name, range]) => own.includes(name) && semver.validRange(range) !== null)
      .map(([name, range]) => ({ name, range, by: `${by} ${version}` }));
  });
  return [...groupBy(needs, ({ name }) => name)].flatMap(([name, all]): IFinding[] => {
    const version = findInstalled(root, name)?.version;
    if (!version) return [];
    const unmet = groupBy(all.filter(({ range }) => !semver.satisfies(version, range)), ({ range }) => range);
    if (unmet.size === 0) return [];
    const reasons = [...unmet].map(([range, items]) => `"${range}" (${items[0]!.by})`);
    return [
      {
        id: 'unsupported-package-version',
        problem: `${name} ${version} is installed, and the SPFx packages need ${reasons.join(' and ')}`,
        fix: `Set ${name} to a version that fits in package.json, and install again. ${COMPATIBILITY} has the version of React for each SPFx version`
      }
    ];
  });
}

function checkNode(spfx: IInstalled[], nodeVersion: string): IFinding[] {
  const unmet = spfx.find(({ json: { engines } }) => {
    const range = engines?.node;
    return range && semver.validRange(range) !== null && !semver.satisfies(nodeVersion, range);
  });
  if (!unmet) return [];
  return [
    {
      id: 'unsupported-node-version',
      problem: `This build runs on Node.js ${nodeVersion}, and ${unmet.name} ${unmet.version} needs "${unmet.json.engines!.node}"`,
      fix: 'Build with a version of Node.js that fits'
    }
  ];
}

/**
 * Compares what is installed with what the installed SPFx packages ask
 * for. The plugin has no list of versions, which each SPFx release would
 * make outdated.
 */
export async function checkPackages(root: string, nodeVersion: string = process.versions.node): Promise<IFinding[]> {
  const file = path.join(root, 'package.json');
  if (!existsSync(file)) return [];
  const { dependencies, devDependencies } = readJson(file);
  const own = Object.keys({ ...dependencies, ...devDependencies });
  const spfx = own
    .filter((name) => SPFX_PACKAGE.test(name))
    .sort()
    .flatMap((name) => findInstalled(root, name) ?? [])
    .filter(({ json }) => json.license === SPFX_LICENSE);
  return [...checkSameVersion(spfx), ...checkRequirements(root, own, spfx), ...checkNode(spfx, nodeVersion)];
}
