import type { ConfigurationFile, HeftConfiguration, IHeftTaskPlugin, IHeftTaskSession } from '@rushstack/heft';
import type { IWebpackPluginAccessor } from '@rushstack/heft-webpack5-plugin';
import type { Stats } from 'webpack';
import { BlobContainer } from './blobStorage.js';
import { readOptions, type IDestination, type ISourceMapUploadPluginOptions } from './options.js';
import { readOutput, removeMaps } from './output.js';
import { getToken } from './signIn.js';

export type { ISourceMapUploadPluginOptions } from './options.js';

export const PLUGIN_NAME: string = 'source-map-upload-plugin';

const WEBPACK_PACKAGE: string = '@rushstack/heft-webpack5-plugin';
const WEBPACK_PLUGIN: string = 'webpack5-plugin';
const SOURCE_MAPS_PACKAGE: string = '@andrewconnell/heft-source-maps-plugin';

/** The part of config/heft.json that this plugin reads. */
interface IHeftJson {
  phasesByName?: Record<string, { tasksByName?: Record<string, { taskPlugin?: { pluginPackage?: string; options?: { includeInPackage?: unknown } } }> }>;
}

// As Heft itself reads the file. Without this, a file replaces the phases of
// the one that it extends. Heft exports only the type, and wants the same
// object each time.
const HEFT_JSON: ConfigurationFile.IProjectConfigurationFileSpecification<IHeftJson> = {
  projectRelativeFilePath: 'config/heft.json',
  jsonSchemaObject: { type: 'object' },
  propertyInheritanceDefaults: {
    object: { inheritanceType: 'merge' as ConfigurationFile.InheritanceType.merge },
    array: { inheritanceType: 'append' as ConfigurationFile.InheritanceType.append }
  }
};

/** Whether the source-maps plugin puts the maps in the .sppkg file, which a later command does. */
async function putsMapsInPackage(heftConfiguration: HeftConfiguration, { logger }: IHeftTaskSession): Promise<boolean> {
  const config = await heftConfiguration.tryLoadProjectConfigurationFileAsync<IHeftJson>(HEFT_JSON, logger.terminal);
  return Object.values(config?.phasesByName ?? {})
    .flatMap(({ tasksByName }) => Object.values(tasksByName ?? {}))
    .some(({ taskPlugin }) => taskPlugin?.pluginPackage === SOURCE_MAPS_PACKAGE && taskPlugin.options?.includeInPackage === true);
}

export default class SourceMapUploadPlugin implements IHeftTaskPlugin<ISourceMapUploadPluginOptions> {
  public apply(session: IHeftTaskSession, heftConfiguration: HeftConfiguration, options: ISourceMapUploadPluginOptions = {}): void {
    const { hooks, logger, parameters } = session;
    const root = heftConfiguration.buildFolderPath;
    const log = (line: string): void => logger.terminal.writeLine(line);

    let hasWebpack = false;
    let builds: Stats[] | undefined;
    session.requestAccessToPluginByName(WEBPACK_PACKAGE, WEBPACK_PLUGIN, (webpack: IWebpackPluginAccessor) => {
      hasWebpack = true;
      webpack.hooks.onEmitStats.tap(PLUGIN_NAME, (stats) => {
        builds = 'stats' in stats ? stats.stats : [stats];
      });
    });

    const upload = async (destination: IDestination): Promise<void> => {
      if (!hasWebpack) {
        throw new Error('This phase has no webpack task. In config/heft.json, move this task to the "build" phase, so that it runs before SPFx packs the output.');
      }
      if (!builds) {
        throw new Error('Webpack did not finish before this task. In config/heft.json, this task needs "taskDependencies": ["webpack"].');
      }
      if (await putsMapsInPackage(heftConfiguration, session)) {
        throw new Error(
          `${SOURCE_MAPS_PACKAGE} has "includeInPackage" on, which publishes the source maps in the .sppkg file. This plugin keeps them private. ` +
            'In config/heft.json, remove the task with that option, or this one.'
        );
      }
      // Everything that can be wrong here comes before the sign-in.
      const { maps, addresses, withMap } = await readOutput(root, builds);
      if (withMap.length > 0) {
        logger.terminal.writeWarningLine(
          `These files contain a source map of a library, or one that this plugin cannot place: ${withMap.join(', ')}. Everyone who can load them can ` +
            'read it. If it has your code, take it out of the file. If an earlier build left the file, build again with --clean.'
        );
      }
      for (const address of addresses) {
        logger.terminal.writeWarningLine(
          address.startsWith(`${destination.origin}/`)
            ? `The bundles have the address of your storage, and everyone who loads them can read it: ${address}. Browsers cannot open a private ` +
                `map there. To leave it out, remove "sourceMappingUrl" from ${SOURCE_MAPS_PACKAGE}.`
            : `The bundles point to ${address} for their source maps. This plugin does not put them there.`
        );
      }

      const container = new BlobContainer(destination, await getToken(destination.signIn), log);
      await container.checkPrivate();
      const uploaded: string[] = [];
      const there: string[] = [];
      for (const map of maps) ((await container.upload(map)) ? uploaded : there).push(map.name);

      // Azure has every map now.
      await removeMaps(root, maps);
      const folder = `${container.url}/${destination.prefix}`;
      if (uploaded.length > 0) log(`Uploaded to ${folder}: ${uploaded.join(', ')}`);
      if (there.length > 0) log(`Already in ${folder}: ${there.join(', ')}`);
      log(`Removed source maps from the output: ${maps.length}`);
    };

    // Watch mode uses this hook in each round, because there is no
    // runIncremental. It never uploads, so once is enough.
    let told = false;
    hooks.run.tapPromise(PLUGIN_NAME, async () => {
      const destination = readOptions(options);
      const idle = !destination
        ? 'Nothing to upload. Set the "accountUrl" and "container" options in config/heft.json.'
        : !parameters.production
          ? 'Uploaded nothing: only production builds upload source maps.'
          : parameters.watch
            ? 'Uploaded nothing: watch mode keeps the source maps. Run "heft build --production" to upload them.'
            : undefined;
      if (destination && !idle) await upload(destination);
      else if (idle && !told) log(idle);
      told = true;
    });
  }
}
