import { readdir, readFile, stat } from 'node:fs/promises';
import * as path from 'node:path';
import type { ConfigurationFile, HeftConfiguration, IScopedLogger } from '@rushstack/heft';

interface IPackageSolution {
  paths?: { packageDir?: string; zippedPackage?: string };
}

// Heft wants the same object each time. It reads the file as SPFx does,
// with comments and "extends". SPFx checks the rest of the file itself.
const CONFIG_FILE: ConfigurationFile.IProjectConfigurationFileSpecification<IPackageSolution> = {
  projectRelativeFilePath: 'config/package-solution.json',
  jsonSchemaObject: {
    type: 'object',
    properties: {
      paths: { type: 'object', properties: { packageDir: { type: 'string' }, zippedPackage: { type: 'string' } } }
    }
  }
};

// Some file systems store times in steps of two seconds.
const CLOCK_SLACK: number = 2000;

export interface ISolutionPackage {
  /** The file name, which the app catalog stores the package under. */
  name: string;
  content: Uint8Array<ArrayBuffer>;
}

/** Reads the .sppkg that this run of Heft made. */
export async function readPackage(heft: HeftConfiguration, { terminal }: IScopedLogger): Promise<ISolutionPackage> {
  const config = await heft.tryLoadProjectConfigurationFileAsync(CONFIG_FILE, terminal);
  if (!config) throw new Error('There is no config/package-solution.json, so this project has no .sppkg to deploy.');

  // The defaults are those of SPFx's own package-solution task.
  const { packageDir = 'sharepoint', zippedPackage = 'solution/ClientSolution.sppkg' } = config.paths ?? {};
  const file = path.join(heft.buildFolderPath, packageDir, zippedPackage);
  const shown = path.relative(heft.buildFolderPath, file).replaceAll('\\', '/');
  const fix =
    'In config/heft.json, this task must be in the "package-solution" phase, with "taskDependencies": ["package-solution"]. ' +
    'Do not use --no-spppkg.';

  const found = await stat(file).catch(() => undefined);
  if (!found?.isFile()) throw new Error(`There is no package at ${shown}: this build did not make one. ${fix}`);
  // An older package can be from other code, or from a development build.
  if (found.mtimeMs < performance.timeOrigin - CLOCK_SLACK) {
    throw new Error(`The package at ${shown} is from an earlier build, and this build did not make a new one. ${fix}`);
  }
  return { name: path.basename(file), content: new Uint8Array(await readFile(file)) };
}

interface IManifest {
  loaderConfig?: { scriptResources?: Record<string, { path?: unknown } | null> };
}

// SPFx adds a hash to the name of a bundle in a production build only.
const HASHED: RegExp = /_[0-9a-f]{8,}\.js$/;
// Webpack writes the name of each module above it, in development only.
const MODULE_NAME: RegExp = /^ {2}!\*\*\* .+ \*\*\*!$/m;

/**
 * The first bundle in the package that a development build made. SPFx packs
 * what is in release/, which a development build writes too. A bundle must
 * have both signs, so that a project with its own file names, or without
 * minification, can still deploy.
 */
export async function findDevelopmentBundle(root: string): Promise<string | undefined> {
  const folder = path.join(root, 'release/manifests');
  for (const file of await readdir(folder).catch(() => [])) {
    if (!file.endsWith('.json')) continue;
    const { loaderConfig } = JSON.parse(await readFile(path.join(folder, file), 'utf8')) as IManifest;
    for (const resource of Object.values(loaderConfig?.scriptResources ?? {})) {
      const bundle = resource?.path;
      if (typeof bundle !== 'string' || HASHED.test(bundle)) continue;
      const text = await readFile(path.join(root, 'release/assets', bundle), 'utf8').catch(() => '');
      if (MODULE_NAME.test(text)) return `release/assets/${bundle}`;
    }
  }
  return undefined;
}
