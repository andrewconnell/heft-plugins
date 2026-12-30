import { readFile, stat, writeFile } from 'node:fs/promises';
import * as path from 'node:path';
import type { HeftConfiguration, IHeftTaskPlugin, IHeftTaskSession } from '@rushstack/heft';
import type { IWebpackPluginAccessor } from '@rushstack/heft-webpack5-plugin';
import type { Compiler, WebpackPluginInstance } from 'webpack';
import { addMaps, type IPackageWithMaps } from './addMaps.js';
import { readFolderUrl, setComment, urlOf } from './comment.js';

export const PLUGIN_NAME: string = 'source-maps-plugin';

// The plugins that run webpack and create its config in SPFx's rig, since
// SPFx 1.22.
const WEBPACK_PACKAGE: string = '@rushstack/heft-webpack5-plugin';
const WEBPACK_PLUGIN: string = 'webpack5-plugin';
const SPFX_PACKAGE: string = '@microsoft/spfx-heft-plugins';
const SPFX_PLUGIN: string = 'spfx-webpack-configuration-plugin';

/** The part that this plugin uses. SPFx reads it when it creates the config. */
interface ISpfxWebpackAccessor {
  readonly properties: { buildSourceMaps?: boolean };
}

/** The part that this plugin uses. SPFx has the same defaults. */
interface IPackageSolution {
  paths?: { packageDir?: string; zippedPackage?: string };
}

/** Every option is described in the JSON schema, which Heft checks. */
export interface ISourceMapsPluginOptions {
  sourceMappingUrl?: string;
  includeInPackage?: boolean;
}

const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

/** Points the bundles to their maps, and says what the build created. */
class SourceMapsWebpackPlugin implements WebpackPluginInstance {
  public constructor(
    private readonly _pickUrl: ((map: string) => string) | undefined,
    private readonly _onDone: (maps: string[], devtool: unknown) => void
  ) {}

  public apply(compiler: Compiler): void {
    const { Compilation, sources } = compiler.webpack;
    let maps: string[] = [];

    compiler.hooks.thisCompilation.tap(PLUGIN_NAME, (compilation) => {
      // Right after webpack writes the maps, and so before SPFx copies the
      // bundles to release/ and creates the manifests.
      const stage = Compilation.PROCESS_ASSETS_STAGE_DEV_TOOLING + 1;
      compilation.hooks.processAssets.tap({ name: PLUGIN_NAME, stage }, () => {
        maps = [];
        for (const { name, source, info } of compilation.getAssets()) {
          const [map] = [info.related?.sourceMap ?? []].flat();
          if (!map) continue;
          maps.push(map);
          if (this._pickUrl) {
            const text = setComment(name, source.source().toString(), this._pickUrl(map));
            compilation.updateAsset(name, new sources.RawSource(text));
          }
        }
      });
    });

    // Never throw here: Heft's watch mode would wait forever. The stage puts
    // this first, because other plugins can add their own errors in this hook,
    // and only those of webpack mean that there are no bundles.
    compiler.hooks.done.tap({ name: PLUGIN_NAME, stage: Number.NEGATIVE_INFINITY }, (stats) => {
      if (!stats.hasErrors()) this._onDone(maps, compiler.options.devtool);
    });
  }
}

export default class SourceMapsPlugin implements IHeftTaskPlugin<ISourceMapsPluginOptions> {
  public apply(
    session: IHeftTaskSession,
    heftConfiguration: HeftConfiguration,
    options: ISourceMapsPluginOptions = {}
  ): void {
    const { hooks, logger, parameters } = session;
    const { sourceMappingUrl, includeInPackage = false } = options;
    const started = Date.now();
    const say = (text: string): void => logger.terminal.writeLine(text);
    let hasWebpack = false;
    let hasSpfx = false;

    // A wrong option fails this task, in every kind of build.
    let folder: string | undefined;
    let wrong: Error | undefined;
    try {
      if (sourceMappingUrl !== undefined) folder = readFolderUrl(sourceMappingUrl);
    } catch (error) {
      wrong = error as Error;
    }

    session.requestAccessToPluginByName(SPFX_PACKAGE, SPFX_PLUGIN, ({ properties }: ISpfxWebpackAccessor) => {
      hasSpfx = true;
      // SPFx's own switch. It also makes the minifier keep the maps, and
      // makes webpack read the maps of the compiled TypeScript. Development
      // builds have all that without it.
      if (parameters.production) properties.buildSourceMaps = true;
    });

    session.requestAccessToPluginByName(WEBPACK_PACKAGE, WEBPACK_PLUGIN, (webpack: IWebpackPluginAccessor) => {
      hasWebpack = true;
      if (!parameters.production || wrong) return;

      let last: string | undefined;
      const onDone = (maps: string[], devtool: unknown): void => {
        const where = webpack.parameters.isServeMode
          ? 'The bundles point to the maps next to them'
          : folder
            ? `The bundles point to ${folder}. Publish the .map files there`
            : 'The bundles do not point to them';
        const text =
          maps.length > 0
            ? `Created source maps in dist: ${maps.length}. ${where}.`
            : `Webpack created no source maps. Its "devtool" setting is ${JSON.stringify(devtool)}. ` +
              'If config/spfx-customize-webpack.js or a webpack patch changes it, remove that change.';
        // In watch mode, say it once.
        if (text !== last) {
          if (maps.length > 0) say(text);
          else logger.terminal.writeWarningLine(text);
        }
        last = text;
      };
      // The dev server has the maps, and the folder has those of a release.
      const pickUrl = webpack.parameters.isServeMode
        ? (map: string) => urlOf(map.split('/').pop()!)
        : folder && ((map: string) => urlOf(map, folder));

      webpack.hooks.onConfigure.tapPromise(PLUGIN_NAME, async (config) => {
        // Two configs can share one list of plugins, so do not change it.
        for (const one of [config].flat()) {
          one.plugins = [...(one.plugins ?? []), new SourceMapsWebpackPlugin(pickUrl || undefined, onDone)];
        }
      });
    });

    // Heft gives access before any task runs, or never. Watch mode uses
    // this hook too, because there is no runIncremental.
    let told = false;
    hooks.run.tapPromise(PLUGIN_NAME, async () => {
      if (wrong) throw wrong;
      const isBuild = hasWebpack || hasSpfx;
      if (isBuild && includeInPackage) {
        throw new Error(
          'The "includeInPackage" option does nothing in the phase that runs webpack. In config/heft.json, set it on a ' +
            'task in the "package-solution" phase, and keep the task in this phase without it.'
        );
      }
      if (!isBuild && folder) {
        throw new Error(
          'The "sourceMappingUrl" option does nothing in a phase without webpack. In config/heft.json, set it on the ' +
            'task in the "build" phase.'
        );
      }
      if (!isBuild && includeInPackage) {
        if (parameters.production) await this._changePackageAsync(session, heftConfiguration, started);
        else say('Added no source maps: SPFx packs the bundles only with --production.');
        return;
      }
      if (told) return;
      told = true;
      if (!isBuild) {
        say(
          'Nothing to do. This phase has no webpack task, and the "includeInPackage" option is off. Add this task to ' +
            'the "build" phase to create source maps, or turn on the option in the "package-solution" phase.'
        );
      } else if (!hasSpfx) {
        say(`Nothing to do: this phase has no SPFx webpack config (${SPFX_PLUGIN}).`);
      } else if (!parameters.production) {
        say('Changed nothing: SPFx creates source maps in development builds.');
      }
    });
  }

  /** Adds the maps to the package that SPFx wrote in this run. */
  private async _changePackageAsync(
    { logger }: IHeftTaskSession,
    heftConfiguration: HeftConfiguration,
    started: number
  ): Promise<void> {
    const root = heftConfiguration.buildFolderPath;
    const config = await heftConfiguration.tryLoadProjectConfigurationFileAsync<IPackageSolution>(
      { projectRelativeFilePath: 'config/package-solution.json', jsonSchemaObject: { type: 'object' } },
      logger.terminal
    );
    const { packageDir = 'sharepoint', zippedPackage = 'solution/ClientSolution.sppkg' } = config?.paths ?? {};
    const file = path.join(root, packageDir, zippedPackage);
    const name = path.relative(root, file).replaceAll('\\', '/');

    // Without the dependency, this task can run before SPFx's task, and
    // change a package that SPFx then replaces. Some file systems round
    // the time of a file to two seconds.
    const written = await stat(file).then(
      ({ mtimeMs }) => mtimeMs,
      () => undefined
    );
    if (written === undefined || written < started - 2000) {
      throw new Error(
        `Could not add the source maps: SPFx did not write ${name} before this task ran. In config/heft.json, the task ` +
          'needs "taskDependencies": ["package-solution"]. If it has that, look for an error of the package-solution ' +
          'task above, and do not use --no-spppkg.'
      );
    }

    const dist = path.join(root, 'dist');
    let result: IPackageWithMaps;
    try {
      result = await addMaps(await readFile(file), async (bundle) => {
        try {
          return await readFile(path.join(dist, `${bundle}.map`));
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
          throw error;
        }
      });
    } catch (error) {
      throw new Error(`Could not add the source maps to ${name}: ${messageOf(error)}.`);
    }

    const { added, without, data } = result;
    if (added.length === 0) {
      throw new Error(
        without.length > 0
          ? `The "includeInPackage" option is on, and there are no source maps. dist has no .map file for ` +
            `${without.join(', ')}. In config/heft.json, add this plugin to the "build" phase too, and run ` +
            '"heft build --production" before "heft package-solution --production".'
          : `The "includeInPackage" option is on, and ${name} has no bundles. Set "includeClientSideAssets" to true in ` +
            'config/package-solution.json, or turn the option off.'
      );
    }
    try {
      await writeFile(file, data);
    } catch (error) {
      throw new Error(`Could not write ${name}: ${messageOf(error)}.`);
    }
    logger.terminal.writeLine(
      `Added source maps to ${name}: ${added.join(', ')}. Everyone who can load the bundles can read the source code.`
    );
    // SPFx has no maps for the files with localized strings.
    if (without.length > 0) logger.terminal.writeLine(`Files without a source map: ${without.join(', ')}.`);
  }
}
