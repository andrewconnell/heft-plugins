import { existsSync, readFileSync } from 'node:fs';
import * as path from 'node:path';
import type { Compilation, Module, ModuleGraph } from 'webpack';
import { list, type IFinding } from './findings.js';

// SPFx's build tools and the generator pin versions of these small helpers,
// so a second copy is normal and a project cannot always avoid it.
const PINNED_BY_SPFX: string[] = ['tslib', '@microsoft/load-themed-styles'];

const SPFX_COMPONENT: RegExp = /^@microsoft\/sp-/;

/** What webpack knows about imports before it joins modules. */
export interface IGraph {
  /** The files that import a module. */
  importers: Map<string, Set<string>>;
  /** Stylesheets that code reads class names from, and that have none. */
  withoutClassNames: Set<string>;
}

interface IPackageFile {
  name: string;
  folder: string;
  /** The path of the file in the package, with forward slashes. */
  file: string;
}

interface ICopy {
  name: string;
  folder: string;
  files: Map<string, number>;
}

/** Finds the package that a file belongs to, or undefined for the project's own. */
type PackageOf = (resource: string) => IPackageFile | undefined;

// In "a/node_modules/b/node_modules/c/file.js", every package that the file
// is in. The lookahead lets the matches overlap.
const IN_PACKAGE: RegExp = /[\\/]node_modules[\\/](?=((?:@[^\\/]+[\\/])?[^\\/.][^\\/]*)[\\/](.+)$)/g;

/** Remembers what it read, so use a new one for each check. */
function createPackageOf(): PackageOf {
  const versions = new Map<string, boolean>();
  const hasVersion = (folder: string): boolean => {
    const known = versions.get(folder) ?? typeof readPackage(folder).version === 'string';
    versions.set(folder, known);
    return known;
  };
  return (resource) => {
    const candidates = [...resource.matchAll(IN_PACKAGE)].map(([, name, file]) => ({
      name: name!.replaceAll('\\', '/'),
      folder: resource.slice(0, -file!.length - 1),
      file: file!.replaceAll('\\', '/')
    }));
    // Some libraries ship a node_modules folder inside themselves. What is
    // in it was not installed, has no version, and is part of the library.
    return candidates.findLast(({ folder }) => hasVersion(folder)) ?? candidates[0];
  };
}

/** How messages name a file: the source, and not what was compiled from it. */
function nameOf(root: string, resource: string): string {
  const name = path.relative(root, resource).replaceAll('\\', '/');
  const source = name.replace(/^lib\//, 'src/');
  const base = source.replace(/\.js$/, '');
  const candidates = [source.replace(/\.css$/, ''), `${base}.ts`, `${base}.tsx`, source];
  return candidates.find((candidate) => existsSync(path.join(root, candidate))) ?? name;
}

export function readGraph(modules: Iterable<Module>, moduleGraph: ModuleGraph): IGraph {
  const graph: IGraph = { importers: new Map(), withoutClassNames: new Set() };
  for (const module of modules) {
    const resource = module.nameForCondition();
    if (!resource) continue;
    const importers = graph.importers.get(resource) ?? new Set();
    graph.importers.set(resource, importers);
    const isOwnStyle = /\.css$/i.test(resource) && !/[\\/]node_modules[\\/]/.test(resource);
    const provided = isOwnStyle && moduleGraph.getProvidedExports(module);
    for (const { originModule, dependency } of moduleGraph.getIncomingConnections(module)) {
      const importer = originModule?.nameForCondition();
      if (!importer) continue;
      importers.add(importer);
      // Not for `import './a.scss'`, which asks for global styles.
      if (Array.isArray(provided) && provided.length === 0 && dependency?.type.endsWith('import specifier')) {
        graph.withoutClassNames.add(resource);
      }
    }
  }
  return graph;
}

/** The files in the bundle of each entry, and in what it loads later. */
function readBundles({ entrypoints, chunkGraph }: Compilation): Map<string, Map<string, number>> {
  const bundles = new Map<string, Map<string, number>>();
  for (const [name, entrypoint] of entrypoints) {
    const files = new Map<string, number>();
    for (const chunk of entrypoint.getEntrypointChunk().getAllReferencedChunks()) {
      for (const module of chunkGraph.getChunkModulesIterable(chunk)) {
        // In production, webpack joins modules into one that lists them.
        const { modules = [module] } = module as Module & { modules?: Module[] };
        for (const item of modules) {
          const resource = item.nameForCondition();
          if (resource) files.set(resource, item.size());
        }
      }
    }
    bundles.set(name, files);
  }
  return bundles;
}

/** The copies of packages among `files`, by package name. */
function readCopies(files: Map<string, number>, packageOf: PackageOf): Map<string, ICopy[]> {
  const copies = new Map<string, ICopy>();
  for (const [resource, size] of files) {
    const found = packageOf(resource);
    if (!found) continue;
    const copy = copies.get(found.folder) ?? { name: found.name, folder: found.folder, files: new Map() };
    copy.files.set(found.file, size);
    copies.set(found.folder, copy);
  }
  const byName = new Map<string, ICopy[]>();
  const sorted = [...copies.values()].sort((a, b) => (a.folder < b.folder ? -1 : 1));
  for (const copy of sorted) byName.set(copy.name, [...(byName.get(copy.name) ?? []), copy]);
  return byName;
}

function readPackage(folder: string): Record<string, unknown> {
  const file = path.join(folder, 'package.json');
  return existsSync(file) ? (JSON.parse(readFileSync(file, 'utf-8')) as Record<string, unknown>) : {};
}

/** Every text in the value of `exports`, whatever its shape. */
function texts(value: unknown): string[] {
  if (typeof value === 'string') return [value];
  return value && typeof value === 'object' ? Object.values(value).flatMap(texts) : [];
}

/** The files that an import of `name`, or of `name/subpath`, can load. */
function entryFiles(folder: string, subpath: string): string[] {
  if (subpath) return [subpath, `${subpath}.js`, `${subpath}/index.js`];
  const { main, module, exports } = readPackage(folder);
  const subpaths = (exports && typeof exports === 'object' ? exports : {}) as Record<string, unknown>;
  // Without a key that starts with ".", all of `exports` is the package's own.
  const fromExports = texts(Object.keys(subpaths).some((key) => key.startsWith('.')) ? subpaths['.'] : exports);
  return [main, module, 'index.js', ...fromExports]
    .filter((file): file is string => typeof file === 'string')
    .map((file) => path.posix.normalize(file))
    .flatMap((file) => [file, `${file}.js`]);
}

function kilobytes(copy: ICopy): string {
  const size = [...copy.files.values()].reduce((total, item) => total + item, 0);
  return `${Math.max(1, Math.round(size / 1000))} kB`;
}

export function checkBundles(
  compilation: Compilation,
  { importers, withoutClassNames }: IGraph,
  root: string,
  externals: string[]
): IFinding[] {
  const bundles = readBundles(compilation);
  const all = new Map([...bundles.values()].flatMap((files) => [...files]));
  const packageOf = createPackageOf();
  const copies = readCopies(all, packageOf);
  const findings: IFinding[] = [];

  const versionOf = (copy: ICopy): string => String(readPackage(copy.folder).version ?? 'no version');
  const describe = (copy: ICopy): string =>
    `${path.relative(root, copy.folder).replaceAll('\\', '/')} (${versionOf(copy)}, ${kilobytes(copy)})`;
  /** Who imports files of a copy, from outside it. */
  const importedBy = (copy: ICopy, files: Iterable<string>): string => {
    const names = [...files].flatMap((file) =>
      [...(importers.get(path.join(copy.folder, file)) ?? [])]
        .filter((importer) => all.has(importer) && packageOf(importer)?.folder !== copy.folder)
        .map((importer) => packageOf(importer)?.name ?? nameOf(root, importer))
    );
    return list([...new Set(names)].sort());
  };

  for (const file of [...withoutClassNames].filter((item) => all.has(item)).sort()) {
    const users = [...importers.get(file)!].map((importer) => nameOf(root, importer)).sort();
    const name = nameOf(root, file);
    findings.push({
      id: 'sass-not-module',
      problem: `${name} has no class names for the code that imports it (${list(users)}). Its name does not end in .module.scss, so its styles are global and the import is empty at runtime`,
      fix: `Rename it to ${path.basename(name).replace(/(\.\w+)$/, '.module$1')}, or import it without a name for global styles`
    });
  }

  const reported = new Set<string>();
  for (const external of externals) {
    const [, name = external, subpath = ''] = /^((?:@[^/]+\/)?[^/]+)\/?(.*)$/.exec(external) ?? [];
    for (const copy of copies.get(name) ?? []) {
      const entries = entryFiles(copy.folder, subpath);
      // Other files of a library such as React can be there on purpose:
      // react-dom/server is not in the copy that SharePoint loads.
      const files = [...copy.files.keys()].filter((file) => SPFX_COMPONENT.test(name) || entries.includes(file));
      if (files.length === 0 || reported.has(copy.folder)) continue;
      reported.add(copy.folder);
      findings.push({
        id: 'bundled-external',
        problem: `The bundle has its own copy of ${name}, which SharePoint loads separately: ${describe(copy)}, imported by ${importedBy(copy, copy.files.keys())}`,
        fix: SPFX_COMPONENT.test(name)
          ? `Import from "${name}", and not from a file in it`
          : `Import "${external}", and not a file in it. Check that config/spfx-customize-webpack.js, config/webpack-patch.json and other plugins leave "externals" as SPFx set it`
      });
    }
  }

  const { dependencies, devDependencies } = readPackage(root);
  const direct = { ...(dependencies as object), ...(devDependencies as object) };
  const advice = (name: string, found: ICopy[]): string => {
    if (new Set(found.map(versionOf)).size === 1) {
      return `The copies have the same version, so "npm dedupe" can often join them. It cannot when a package between them needs another version in the same place`;
    }
    // npm refuses another version than the project's own dependency has.
    const [accepted, version] = name in direct ? ['the version in your package.json', `$${name}`] : ['one version', '<version>'];
    return `Then update the packages that need the older version. Or, if they all accept ${accepted}, add "${name}": "${version}" to "overrides" in package.json and run "npm update ${name}"`;
  };
  for (const [name, found] of copies) {
    if (found.length < 2 || PINNED_BY_SPFX.includes(name)) continue;
    // Two bundles can each have another copy. Neither loads both.
    const where = [...bundles].filter(([, files]) => (readCopies(files, packageOf).get(name)?.length ?? 0) > 1).map(([bundle]) => bundle);
    if (where.length === 0) continue;
    const details = found.map((copy) => `${describe(copy)}, imported by ${importedBy(copy, copy.files.keys())}`);
    findings.push({
      id: 'duplicate-package',
      problem: `There are ${found.length} copies of ${name} in ${list(where)}: ${details.join('; ')}`,
      fix: `Find out why with "npm ls ${name}". ${advice(name, found)}`
    });
  }

  for (const copy of copies.get('lodash') ?? []) {
    const main = path.join(copy.folder, 'lodash.js');
    const users = [...(importers.get(main) ?? [])].filter((importer) => all.has(importer) && !packageOf(importer));
    if (!all.has(main) || users.length === 0) continue;
    findings.push({
      id: 'whole-lodash',
      problem: `The bundle has all of lodash (${kilobytes(copy)}), imported by ${list(users.map((user) => nameOf(root, user)).sort())}`,
      fix: 'Import from "@microsoft/sp-lodash-subset", which SharePoint loads anyway, if it has the function. Or import one function: import debounce from "lodash/debounce"'
    });
  }
  return findings;
}
