import { existsSync, globSync, realpathSync } from 'node:fs';
import { readFile, rm } from 'node:fs/promises';
import * as path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import type { Compilation, Module, Stats } from 'webpack';
import type { IMap } from './blobStorage.js';
import { addressOf, findMapInside, findMapObjects, type IMapObject } from './comment.js';

/** A map, and each place in the output that has it. */
export interface IOutputMap extends IMap {
  files: string[];
}

export interface IOutput {
  maps: IOutputMap[];
  /** The addresses that the bundles have for their maps. */
  addresses: string[];
  /** Files with a map inside that is from a library, or that this plugin cannot place. */
  withMap: string[];
}

function isInside(folder: string, file: string): boolean {
  const relative = path.relative(folder, file);
  return !/^\.\.(?:[\\/]|$)/.test(relative) && !path.isAbsolute(relative);
}

/** One name for a file or folder that is also reached through a link, so that paths can be compared. */
const realPath = (file: string): string => (existsSync(file) ? realpathSync(file) : file);

/**
 * The files that webpack built, also in the compilers that some loaders start.
 * Files that the project only copies to dist are assets too, and not in here.
 */
function builtFiles({ chunks, children }: Compilation): string[] {
  return [...[...chunks].flatMap((chunk) => [...chunk.files]), ...children.flatMap(builtFiles)];
}

const LIBRARY: RegExp = /(?:^|[\\/])node_modules[\\/]/;

function modulesOf({ modules, children }: Compilation): Module[] {
  // Webpack can join modules into one, which then has them in a list.
  const all = [...modules].flatMap((module) => [module, ...((module as { modules?: Module[] }).modules ?? [])]);
  return [...all, ...children.flatMap(modulesOf)];
}

/** Finds out whether a map has only code of libraries. */
function createIsFromLibrary(compilations: Compilation[]): (map: IMapObject) => boolean {
  const keyOf = ({ sources, sourcesContent, mappings }: IMapObject): string => JSON.stringify([sources, sourcesContent, mappings]);
  let known: Set<string> | undefined;
  return (map) => {
    if (map.sources.length > 0 && map.sources.every((source) => LIBRARY.test(String(source)))) return true;
    // A library can come with such a map, and its paths then look like those
    // of a project. Webpack knows which module it came in.
    known ??= new Set(
      compilations
        .flatMap(modulesOf)
        .filter((module) => LIBRARY.test((module as { resource?: string }).resource ?? ''))
        .flatMap((module) => findMapObjects(module.originalSource()?.source().toString() ?? ''))
        .map(keyOf)
    );
    return known.has(keyOf(map));
  };
}

/**
 * Finds the maps that webpack wrote in this build. Throws when the output
 * could be published with a map, or with a bundle that misses one.
 */
export async function readOutput(project: string, builds: Stats[]): Promise<IOutput> {
  const root = realPath(project);
  const nameOf = (file: string): string => path.relative(root, file).replaceAll('\\', '/');
  const outputs = builds.map(({ compilation }) => {
    const folder = compilation.outputOptions.path ?? path.join(root, 'dist');
    // A name can have a query, which is not in the name of the file. It can
    // also start with "..", which webpack resolves before any link.
    return { compilation, folder: realPath(folder), fileOf: (name: string) => realPath(path.resolve(folder, name.split('?')[0])) };
  });
  const assets = new Set(outputs.flatMap(({ compilation, fileOf }) => compilation.getAssets().map(({ name }) => fileOf(name))));
  const written = [...assets].filter((file) => file.endsWith('.map')).sort();

  const findAll = (...names: string[]): string[] =>
    globSync(['dist', 'release'].flatMap((folder) => names.map((name) => `${folder}/**/${name}`)), { cwd: root }).map((file) => realPath(path.join(root, file)));
  const isNotOurs = findAll('*.map').filter((file) => !assets.has(file));
  if (isNotOurs.length > 0) {
    throw new Error(
      `The output has source maps that webpack did not write in this build: ${isNotOurs.map(nameOf).sort().join(', ')}. They could be ` +
        'published. Build again with --clean. If they come back, another task puts them there: remove that.'
    );
  }

  const roots = [...outputs.map(({ folder }) => folder), realPath(path.join(root, 'release/assets')), root];
  const nameIn = (file: string): string | undefined => {
    const folder = roots.find((one) => isInside(one, file));
    return folder && path.relative(folder, file).replaceAll('\\', '/');
  };

  const isScript = (file: string): boolean => /\.(?:[cm]?js|css)$/.test(file) && existsSync(file);
  const ours = [...assets].filter(isScript).sort();
  // SPFx copies the bundles to release/assets, where they have the same name.
  const built = new Set(outputs.flatMap(({ compilation, fileOf }) => builtFiles(compilation).map((name) => nameIn(fileOf(name)))));
  const inside = new Map<string, string>();
  const asObject = new Map<string, string>();
  const isFromLibrary = createIsFromLibrary(outputs.map(({ compilation }) => compilation));
  const withMap = new Map<string, string>();
  for (const file of new Set([...ours, ...findAll('*.js', '*.cjs', '*.mjs', '*.css').sort()])) {
    const text = await readFile(file, 'utf8');
    const found = findMapInside(file, text);
    const objects = findMapObjects(text);
    if (!found && objects.length === 0) continue;
    const name = nameIn(file) ?? file;
    const list = !built.has(name) ? withMap : found === 'comment' ? inside : objects.some((map) => !isFromLibrary(map)) ? asObject : withMap;
    if (!list.has(name)) list.set(name, nameOf(file));
  }
  if (inside.size > 0) {
    throw new Error(
      `These files contain their source map, which everyone who can load them could read: ${[...inside.values()].join(', ')}. Nothing was ` +
        'uploaded. Remove the "devtool" setting, or the webpack plugin, that puts it there from config/spfx-customize-webpack.js or the webpack ' +
        'patch. Then build again with --clean, and do not package or deploy before the build passes.'
    );
  }
  if (asObject.size > 0) {
    throw new Error(
      `These files contain the source map of a module in their code, which everyone who can load them could read: ${[...asObject.values()].join(', ')}. ` +
        'Nothing was uploaded. css-loader writes such maps when webpack creates source maps: set "sourceMap": false in its options, where ' +
        'config/spfx-customize-webpack.js or the webpack patch adds it. Then build again with --clean, and do not package or deploy before the build passes.'
    );
  }
  if (written.length === 0) {
    throw new Error(
      'There are no source maps to upload. SPFx creates none in production builds: add @andrewconnell/heft-source-maps-plugin to the "build" ' +
        'phase in config/heft.json.'
    );
  }

  const maps = new Map<string, IOutputMap>();
  for (const file of written) {
    const name = nameIn(file);
    if (name === undefined) throw new Error(`Webpack wrote the source map ${file} outside the project. Change its output to a folder in the project.`);
    const data = await readFile(file).catch(() => {
      throw new Error(`Could not read ${nameOf(file)}, which webpack wrote. Look for another task that moves or deletes source maps.`);
    });
    const same = maps.get(name);
    if (!same) maps.set(name, { name, data, files: [file] });
    else if (same.data.equals(data)) same.files.push(file);
    else throw new Error(`${nameOf(same.files[0])} and ${nameOf(file)} are different source maps with one name. Give their bundles different names.`);
  }

  const lost: string[] = [];
  const addresses = new Set<string>();
  for (const file of ours) {
    const comment = addressOf(file, await readFile(file, 'utf8'));
    if (comment === undefined || !URL.canParse(comment, pathToFileURL(file).href)) continue;
    const url = new URL(comment, pathToFileURL(file));
    if (/^https?:$/.test(url.protocol)) addresses.add(new URL('.', url).href);
    else if (url.protocol === 'file:' && url.host === '' && written.includes(fileURLToPath(new URL(url.pathname, url)))) lost.push(nameOf(file));
  }
  if (lost.length > 0) {
    throw new Error(
      `These files point to a source map next to them, which this plugin would remove: ${lost.join(', ')}. Nothing was uploaded. If webpack ` +
        'builds them, remove the "devtool" setting from config/spfx-customize-webpack.js or the webpack patch that has it. If the project only ' +
        'copies them, do not copy the source map.'
    );
  }
  return { maps: [...maps.values()], addresses: [...addresses], withMap: [...withMap.values()] };
}

/** Deletes the maps. Call it only when every one is uploaded. */
export async function removeMaps(project: string, maps: IOutputMap[]): Promise<void> {
  const root = realPath(project);
  const left: string[] = [];
  for (const file of maps.flatMap(({ files }) => files)) {
    await rm(file, { force: true }).catch(() => left.push(path.relative(root, file).replaceAll('\\', '/')));
  }
  if (left.length > 0) {
    throw new Error(`The source maps are uploaded, and these could not be deleted: ${left.join(', ')}. Delete them before you package or deploy.`);
  }
}
