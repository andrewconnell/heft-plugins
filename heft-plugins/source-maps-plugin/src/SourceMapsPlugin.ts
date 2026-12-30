import { statSync } from 'node:fs';
import { readFile, rename, rm, writeFile } from 'node:fs/promises';
import * as path from 'node:path';
import type { HeftConfiguration, IHeftTaskPlugin, IHeftTaskSession } from '@rushstack/heft';
import type { IWebpackPluginAccessor } from '@rushstack/heft-webpack5-plugin';
import type { Compiler, WebpackPluginInstance } from 'webpack';
import { addMaps, type IPackageWithMaps } from './addMaps.js';
import { commentOf, hasInlineMap, readFolderUrl, setComment, urlOf } from './comment.js';

export const PLUGIN_NAME: string = 'source-maps-plugin';

// The plugins that run webpack and create its config in SPFx's rig, since
// SPFx 1.22.
const WEBPACK_PACKAGE: string = '@rushstack/heft-webpack5-plugin';
const WEBPACK_PLUGIN: string = 'webpack5-plugin';
const SPFX_PACKAGE: string = '@microsoft/spfx-heft-plugins';
const SPFX_PLUGIN: string = 'spfx-webpack-configuration-plugin';

/** The part that this plugin uses. SPFx reads it when it creates the config. */
interface ISpfxWebpackAccessor {
  readonly properties?: { buildSourceMaps?: boolean };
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

/** The files that webpack adds a comment to. */
const BUNDLE: RegExp = /\.(?:[cm]?js|css)$/;

const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

// SPFx does not document the switch, so a new version can rename it.
const UNSUPPORTED: string = 'Otherwise, this version of SPFx is not supported: see "Supported versions" in the README.';

/** What a build created, read from the final text of its bundles. */
interface IResult {
  /** The number of .map files. */
  maps: number;
  /** For each bundle with a .map file, where it says that the map is. */
  comments: (string | undefined)[];
  /** The bundles that contain their map. */
  inline: string[];
  devtool: unknown;
}

/** Points the bundles to their maps, and says what the build created. */
class SourceMapsWebpackPlugin implements WebpackPluginInstance {
  public constructor(
    private readonly _pickUrl: ((map: string) => string) | undefined,
    private readonly _onDone: (result: IResult) => void
  ) {}

  public apply(compiler: Compiler): void {
    const { Compilation, sources } = compiler.webpack;
    let result: IResult | undefined;

    compiler.hooks.thisCompilation.tap(PLUGIN_NAME, (compilation) => {
      result = undefined;
      const mapOf = (info: { related?: { sourceMap?: string | string[] } }): string | undefined =>
        [info.related?.sourceMap ?? []].flat()[0];

      // Right after webpack writes the maps, and so before SPFx copies the
      // bundles to release/ and creates the manifests.
      const stage = Compilation.PROCESS_ASSETS_STAGE_DEV_TOOLING + 1;
      compilation.hooks.processAssets.tap({ name: PLUGIN_NAME, stage }, () => {
        for (const { name, source, info } of compilation.getAssets()) {
          if (!BUNDLE.test(name)) continue;
          const map = mapOf(info);
          const text =
            map && this._pickUrl
              ? new sources.RawSource(setComment(name, source.source().toString(), this._pickUrl(map)))
              : source;
          // The hash in the name does not depend on the comment, and webpack
          // never replaces an immutable file. Without this, a bundle of an
          // earlier build keeps its comment.
          compilation.updateAsset(name, text, { immutable: false });
        }
      });

      // The project can set another "devtool", so do not assume what the
      // bundles say. Later, webpack no longer has their text.
      compilation.hooks.afterProcessAssets.tap(PLUGIN_NAME, () => {
        // SPFx's copies in release/ are assets outside of the folder.
        const bundles = compilation.getAssets().filter(({ name }) => BUNDLE.test(name) && !name.startsWith('..'));
        result = { maps: 0, comments: [], inline: [], devtool: compiler.options.devtool };
        for (const { name, source, info } of bundles) {
          const text = source.source().toString();
          if (hasInlineMap(text)) result.inline.push(name);
          if (!mapOf(info)) continue;
          result.maps += 1;
          result.comments.push(commentOf(text));
        }
      });
    });

    // Never throw here: Heft's watch mode would wait forever. The stage puts
    // this first, because other plugins can add their own errors in this hook,
    // and only those of webpack mean that there are no bundles.
    compiler.hooks.done.tap({ name: PLUGIN_NAME, stage: Number.NEGATIVE_INFINITY }, (stats) => {
      if (result && !stats.hasErrors()) this._onDone(result);
    });
  }
}

/** The package, and which version of it was there when the plugin loaded. */
interface ITarget {
  file: string;
  name: string;
  before: string | undefined;
}

/** Changes when a file is written. The size helps where times are rounded. */
function versionOf(file: string): string | undefined {
  const stats = statSync(file, { bigint: true, throwIfNoEntry: false });
  return stats && `${stats.mtimeNs} ${stats.size}`;
}

export default class SourceMapsPlugin implements IHeftTaskPlugin<ISourceMapsPluginOptions> {
  public apply(
    session: IHeftTaskSession,
    heftConfiguration: HeftConfiguration,
    options: ISourceMapsPluginOptions = {}
  ): void {
    const { hooks, logger, parameters } = session;
    const { sourceMappingUrl, includeInPackage = false } = options;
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

    session.requestAccessToPluginByName(SPFX_PACKAGE, SPFX_PLUGIN, (spfx: ISpfxWebpackAccessor) => {
      hasSpfx = true;
      // SPFx's own switch. It also makes the minifier keep the maps, and
      // makes webpack read the maps of the compiled TypeScript. Development
      // builds have all that without it. If it is gone, the result says so.
      if (parameters.production && spfx.properties) spfx.properties.buildSourceMaps = true;
    });

    session.requestAccessToPluginByName(WEBPACK_PACKAGE, WEBPACK_PLUGIN, (webpack: IWebpackPluginAccessor) => {
      hasWebpack = true;
      if (!parameters.production || wrong) return;

      const report = ({ maps, comments, inline, devtool }: IResult): string[] => {
        const setting = `"devtool" setting is ${JSON.stringify(devtool)}`;
        const remove = 'If config/spfx-customize-webpack.js or a webpack patch changes it, remove that change.';
        const lines: string[] = [];
        if (maps > 0) {
          const where = comments.map((url) => {
            if (url === undefined) return 'The bundles do not point to them.';
            if (folder && url.startsWith(folder)) return `The bundles point to ${folder}. Publish the .map files there.`;
            const reason = webpack.parameters.isServeMode ? '' : `, because webpack's ${setting}`;
            return `The bundles point to ${/^https?:/.test(url) ? url : 'the maps next to them'}${reason}.`;
          });
          lines.push(`Created source maps in dist: ${maps}. ${[...new Set(where)].join(' ')}`);
        }
        if (inline.length > 0) {
          lines.push(
            'These bundles contain their source map, so everyone who can load them can read the source code: ' +
              `${inline.join(', ')}. Webpack's ${setting}. ${remove}`
          );
        }
        if (lines.length === 0) lines.push(`Webpack created no source maps. Its ${setting}. ${remove} ${UNSUPPORTED}`);
        return lines;
      };
      const createOnDone = (): ((result: IResult) => void) => {
        let last = '';
        return (result) => {
          const lines = report(result);
          // In watch mode, say it once.
          if (lines.join() === last) return;
          last = lines.join();
          for (const line of lines) {
            if (line.startsWith('Created')) say(line);
            else logger.terminal.writeWarningLine(line);
          }
        };
      };
      // The dev server has the maps, and the folder has those of a release.
      const pickUrl = webpack.parameters.isServeMode
        ? (map: string) => urlOf(map.split('/').pop()!)
        : folder && ((map: string) => urlOf(map, folder));

      webpack.hooks.onConfigure.tapPromise(PLUGIN_NAME, async (config) => {
        // Two configs can share one list of plugins, so do not change it.
        for (const one of [config].flat()) {
          one.plugins = [...(one.plugins ?? []), new SourceMapsWebpackPlugin(pickUrl || undefined, createOnDone())];
        }
      });
    });

    // What the package is before any task runs, so that the task knows whether
    // SPFx wrote it in this run.
    let target: ITarget | undefined;
    if (includeInPackage && parameters.production) target = this._findPackage(session, heftConfiguration);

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
        if (target) await this._changePackageAsync(session, heftConfiguration.buildFolderPath, target);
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

  private _findPackage({ logger }: IHeftTaskSession, heftConfiguration: HeftConfiguration): ITarget {
    const root = heftConfiguration.buildFolderPath;
    const config = heftConfiguration.tryLoadProjectConfigurationFile<IPackageSolution>(
      { projectRelativeFilePath: 'config/package-solution.json', jsonSchemaObject: { type: 'object' } },
      logger.terminal
    );
    const { packageDir = 'sharepoint', zippedPackage = 'solution/ClientSolution.sppkg' } = config?.paths ?? {};
    const file = path.join(root, packageDir, zippedPackage);
    return { file, name: path.relative(root, file).replaceAll('\\', '/'), before: versionOf(file) };
  }

  /** Adds the maps to the package that SPFx wrote in this run. */
  private async _changePackageAsync({ logger }: IHeftTaskSession, root: string, target: ITarget): Promise<void> {
    const { file, name, before } = target;

    // Without the dependency, this task can run before SPFx's task, and
    // change a package that SPFx then replaces.
    const now = versionOf(file);
    if (now === undefined || now === before) {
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
            `"heft build --clean --production" before "heft package-solution --production". ${UNSUPPORTED}`
          : `The "includeInPackage" option is on, and ${name} has no bundles. Set "includeClientSideAssets" to true in ` +
            'config/package-solution.json, or turn the option off.'
      );
    }
    // A write that stops halfway must not leave a damaged package.
    const temporary = `${file}.tmp`;
    try {
      await writeFile(temporary, data);
      await rename(temporary, file);
    } catch (error) {
      await rm(temporary, { force: true }).catch(() => {});
      throw new Error(`Could not write ${name}: ${messageOf(error)}.`);
    }
    logger.terminal.writeLine(
      `Added source maps to ${name}: ${added.join(', ')}. Everyone who can load the bundles can read the source code.`
    );
    // SPFx has no maps for the files with localized strings.
    if (without.length > 0) {
      logger.terminal.writeLine(
        `Files without a source map: ${without.join(', ')}. This is normal for files with localized strings. If a bundle ` +
          'with code is in the list, run "heft build --clean --production", with this plugin in the "build" phase, and ' +
          'package again.'
      );
    }
  }
}
