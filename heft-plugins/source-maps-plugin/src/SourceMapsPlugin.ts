import { statSync } from 'node:fs';
import { readFile, rename, rm, writeFile } from 'node:fs/promises';
import * as path from 'node:path';
import type { HeftConfiguration, IHeftTaskPlugin, IHeftTaskSession } from '@rushstack/heft';
import type { IWebpackPluginAccessor } from '@rushstack/heft-webpack5-plugin';
import type { Compilation, Compiler, WebpackPluginInstance } from 'webpack';
import { addMaps, type IPackageWithMaps } from './addMaps.js';
import { commentOf, hasOwnMap, putsMapsInBundles, readFolderUrl, setComment, urlOf } from './comment.js';
import { createIsFromLibrary, findMapObjects } from './mapObjects.js';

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

/**
 * The files that webpack built, also in the compilers that some loaders start.
 * Files that the project only copies to dist are assets too, and not in here.
 */
function builtFiles({ chunks, children }: Compilation): Set<string> {
  const files = [...chunks].flatMap((chunk) => [...chunk.files]).filter((file) => BUNDLE.test(file));
  return new Set([...files, ...children.flatMap((child) => [...builtFiles(child)])]);
}

/** What a build created, read from the final text of its bundles. */
interface IResult {
  /** The number of .map files. */
  maps: number;
  /** For each bundle with a .map file, where it says that the map is. */
  comments: (string | undefined)[];
  /** The bundles with a map of a library in their code. */
  libraries: string[];
  devtool: unknown;
}

/** Points the bundles to their maps, and refuses bundles that contain them. */
class SourceMapsWebpackPlugin implements WebpackPluginInstance {
  public constructor(
    private readonly _pickUrl: ((map: string) => string) | undefined,
    private readonly _onDone: (result: IResult) => void
  ) {}

  public apply(compiler: Compiler): void {
    const { Compilation, WebpackError, sources } = compiler.webpack;
    const { devtool } = compiler.options;
    let result: IResult | undefined;
    let refused = false;

    compiler.hooks.thisCompilation.tap(PLUGIN_NAME, (compilation) => {
      result = undefined;
      refused = false;
      const mapOf = (info: { related?: { sourceMap?: string | string[] } }): string | undefined =>
        [info.related?.sourceMap ?? []].flat()[0];

      // Right after webpack writes the maps, and so before SPFx copies the
      // bundles to release/ and creates the manifests.
      const stage = Compilation.PROCESS_ASSETS_STAGE_DEV_TOOLING + 1;
      compilation.hooks.processAssets.tap({ name: PLUGIN_NAME, stage }, () => {
        const built = builtFiles(compilation);
        for (const { name, source, info } of compilation.getAssets()) {
          if (!built.has(name)) continue;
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
        const built = builtFiles(compilation);
        const bundles = compilation.getAssets().filter(({ name }) => built.has(name));
        result = { maps: 0, comments: [], libraries: [], devtool };
        const inline: string[] = [];
        const asObject: string[] = [];
        const isFromLibrary = createIsFromLibrary([compilation]);
        for (const { name, source, info } of bundles) {
          const text = source.source().toString();
          if (hasOwnMap(name, text, devtool)) inline.push(name);
          const objects = findMapObjects(text);
          if (objects.some((map) => !isFromLibrary(map))) asObject.push(name);
          else if (objects.length > 0) result.libraries.push(name);
          if (!mapOf(info)) continue;
          result.maps += 1;
          result.comments.push(commentOf(name, text));
        }
        if (asObject.length > 0) {
          refused = true;
          compilation.errors.push(
            new WebpackError(
              `These bundles contain the source map of a module, which everyone who can load them could read: ${asObject.join(', ')}. ` +
                'They were not written. The map has the source code of the module. css-loader writes such maps when webpack creates ' +
                'source maps: set "sourceMap": false in its options, where config/spfx-customize-webpack.js or the webpack patch ' +
                'adds it. If your code imports a map as a file, load it at run time instead. ' +
                'Then build again with --clean, and do not package or deploy before the build passes: the release folder ' +
                'can have bundles of an earlier build.'
            )
          );
        }
        if (inline.length === 0) return;
        refused = true;
        compilation.errors.push(
          new WebpackError(
            `These bundles contain their source map, which everyone who can load them could read: ${inline.join(', ')}. ` +
              'They were not written. A source map has the names and paths of your source files, and most have the source ' +
              `code too. The cause is ${
                putsMapsInBundles(devtool)
                  ? `webpack's "devtool" setting, "${devtool}"`
                  : 'a webpack plugin, such as SourceMapDevToolPlugin'
              }. Remove it from config/spfx-customize-webpack.js or the webpack patch that adds it, or use it only in ` +
              'development builds. Then build again with --clean, and do not package or deploy before the build passes: the ' +
              'release folder can have bundles of an earlier build.'
          )
        );
      });
    });

    // Whatever "optimization.emitOnErrors" is, a later command must not find
    // these bundles in release/ and pack or deploy them.
    compiler.hooks.shouldEmit.tap(PLUGIN_NAME, () => (refused ? false : undefined));

    // Other plugins can add their own errors in `done`, and only those of
    // webpack mean that there are no bundles. Without bundles, `afterEmit`
    // does not run.
    let webpackFailed = true;
    compiler.hooks.compile.tap(PLUGIN_NAME, () => {
      webpackFailed = true;
    });
    compiler.hooks.afterEmit.tap({ name: PLUGIN_NAME, stage: Number.MIN_SAFE_INTEGER }, (compilation) => {
      webpackFailed = compilation.getStats().hasErrors();
    });
    compiler.hooks.done.tap(PLUGIN_NAME, () => {
      if (result && !webpackFailed) this._onDone(result);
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

      const report = ({ maps, comments, devtool }: IResult): string => {
        if (maps === 0) {
          const code = devtool === 'eval' ? ' The bundles contain the compiled code with its comments, not minified.' : '';
          return (
            `Webpack created no source maps. Its "devtool" setting is ${JSON.stringify(devtool)}.${code} If ` +
            `config/spfx-customize-webpack.js or a webpack patch changes it, remove that change. ${UNSUPPORTED}`
          );
        }
        // SPFx's switch sets a "hidden" one, which adds no comment.
        const own = typeof devtool === 'string' && !devtool.startsWith('hidden');
        const reason = own ? `webpack's "devtool" setting is "${devtool}"` : 'a webpack plugin adds that comment';
        const where = comments.map((url) => {
          if (url === undefined) return 'The bundles do not point to them.';
          if (folder && url.startsWith(folder)) return `The bundles point to ${folder}. Publish the .map files there.`;
          const target = /^https?:/.test(url) ? url : 'the maps next to them';
          if (webpack.parameters.isServeMode) return `The bundles point to ${target}.`;
          return `The bundles point to ${target}, because ${reason}. SPFx does not deploy the maps.`;
        });
        return `Created source maps in dist: ${maps}. ${[...new Set(where)].join(' ')}`;
      };
      const createOnDone = (): ((result: IResult) => void) => {
        let last = '';
        let lastLibraries = '';
        return (result) => {
          const libraries = result.libraries.join(', ');
          if (libraries && libraries !== lastLibraries) {
            logger.terminal.writeWarningLine(
              `These bundles contain a source map of a library, which everyone who can load them can read: ${libraries}. It has no code ` +
                'of this project. If css-loader adds it, "sourceMap": false in its options leaves it out.'
            );
          }
          lastLibraries = libraries;
          const line = report(result);
          // In watch mode, say it once.
          if (line === last) return;
          last = line;
          if (result.maps > 0) say(line);
          else logger.terminal.writeWarningLine(line);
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
