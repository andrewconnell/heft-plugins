import { existsSync, globSync, realpathSync } from 'node:fs';
import { readFile, rm } from 'node:fs/promises';
import * as path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import type { Stats } from 'webpack';
import type { IMap } from './blobStorage.js';

/** A map, and each place in the output that has it. */
export interface IOutputMap extends IMap {
  files: string[];
}

export interface IOutput {
  maps: IOutputMap[];
  /** The addresses that the bundles have for their maps. */
  addresses: string[];
}

const COMMENT: RegExp = /(?:^|\n)(?:\/\/|\/\*)[#@] ?sourceMappingURL=([^\s'"`*]+)/g;

function isInside(folder: string, file: string): boolean {
  const relative = path.relative(folder, file);
  return !/^\.\.(?:[\\/]|$)/.test(relative) && !path.isAbsolute(relative);
}

/** One name for a folder that is also reached through a link, so that paths can be compared. */
const realPath = (folder: string): string => (existsSync(folder) ? realpathSync(folder) : folder);

/** Where a bundle says that its map is. Code above the last lines can have such text too. */
function commentOf(text: string): string | undefined {
  return [...text.slice(-10_000).matchAll(COMMENT)].at(-1)?.[1];
}

/**
 * Finds the maps that webpack wrote in this build. Throws when the output
 * could be published with a map, or with a bundle that misses one.
 */
export async function readOutput(project: string, builds: Stats[]): Promise<IOutput> {
  const root = realPath(project);
  const nameOf = (file: string): string => path.relative(root, file).replaceAll('\\', '/');
  const outputs = builds.map(({ compilation }) => ({ compilation, folder: realPath(compilation.outputOptions.path ?? path.join(root, 'dist')) }));
  const assets = new Set(
    // A name can have a query, which is not in the name of the file.
    outputs.flatMap(({ compilation, folder }) => compilation.getAssets().map(({ name }) => path.resolve(folder, name.split('?')[0])))
  );
  const written = [...assets].filter((file) => file.endsWith('.map')).sort();

  const isNotOurs = globSync(['dist/**/*.map', 'release/**/*.map'], { cwd: root })
    .map((file) => path.join(root, file))
    .filter((file) => !assets.has(file));
  if (isNotOurs.length > 0) {
    throw new Error(
      `The output has source maps that webpack did not write in this build: ${isNotOurs.map(nameOf).sort().join(', ')}. They could be ` +
        'published. Build again with --clean. If they come back, another task puts them there: remove that.'
    );
  }
  if (written.length === 0) {
    throw new Error(
      'There are no source maps to upload. SPFx creates none in production builds: add @andrewconnell/heft-source-maps-plugin to the "build" ' +
        'phase in config/heft.json.'
    );
  }

  const roots = [...outputs.map(({ folder }) => folder), path.join(root, 'release/assets'), root];
  const maps = new Map<string, IOutputMap>();
  for (const file of written) {
    const folder = roots.find((one) => isInside(one, file));
    if (folder === undefined) throw new Error(`Webpack wrote the source map ${file} outside the project. Change its output to a folder in the project.`);
    const name = path.relative(folder, file).replaceAll('\\', '/');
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
  for (const file of [...assets].filter((one) => /\.(?:[cm]?js|css)$/.test(one) && existsSync(one)).sort()) {
    const comment = commentOf(await readFile(file, 'utf8'));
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
  return { maps: [...maps.values()], addresses: [...addresses] };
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
