import { readFile } from 'node:fs/promises';
import * as path from 'node:path';
import { isPromise } from 'node:util/types';
import type { HeftConfiguration, IHeftTaskPlugin, IHeftTaskSession } from '@rushstack/heft';
import type { IWebpackConfiguration, IWebpackPluginAccessor } from '@rushstack/heft-webpack5-plugin';
import { hideValues } from './hideValues.js';
import { isInstalled, loadPlugin, messageOf, packageName, type PluginFactory } from './loadPlugin.js';

export const PLUGIN_NAME: string = 'webpack-plugins-plugin';

// The plugin that runs webpack in SPFx's rig, since SPFx 1.22.
const WEBPACK_PACKAGE: string = '@rushstack/heft-webpack5-plugin';
const WEBPACK_PLUGIN: string = 'webpack5-plugin';

/** Every option is described in the JSON schema, which Heft checks. */
export interface IWebpackPluginEntry {
  package: string;
  export?: string;
  options?: unknown;
}

export interface IWebpackPluginsPluginOptions {
  plugins?: IWebpackPluginEntry[];
}

type ConfigPlugins = NonNullable<Exclude<IWebpackConfiguration, unknown[] | undefined>['plugins']>;

/** How messages name an entry, such as `webpack BannerPlugin`. */
const label = (entry: IWebpackPluginEntry): string => entry.package + (entry.export ? ` ${entry.export}` : '');

// The build prints webpack's version only after the plugins were added.
const FIND_VERSION: string =
  'Remove this entry, build once, and install the version in "Using Webpack version …" with "npm install --save-dev --save-exact webpack@<version>"';

async function readVersion(findWebpack: () => Promise<string>): Promise<string | undefined> {
  try {
    return (JSON.parse(await readFile(path.join(await findWebpack(), 'package.json'), 'utf-8')) as { version: string }).version;
  } catch {
    return undefined;
  }
}

/** How to install the webpack that the build uses, and no other version. */
async function installWebpack(findWebpack: () => Promise<string>): Promise<string> {
  const version = await readVersion(findWebpack);
  return version ? `Run "npm install --save-dev --save-exact webpack@${version}", which is the webpack of this build` : FIND_VERSION;
}

/** For a package that needs a file of webpack that is not there. */
async function otherVersion(name: string, findWebpack: () => Promise<string>): Promise<string> {
  const version = (await readVersion(findWebpack)) ?? 'as installed';
  return `This version of ${name} does not support webpack ${version}, which is the webpack of this build. Install another version of ${name}`;
}

/** Creates one plugin. A plugin can change its options, so it gets a copy. */
function create(factory: PluginFactory, { options }: IWebpackPluginEntry): unknown {
  let plugin: unknown;
  try {
    plugin = options === undefined ? factory() : factory(structuredClone(options));
  } catch (error) {
    throw new Error(`it could not be created. Correct "options". The error was: ${hideValues(messageOf(error), options)}`);
  }
  // An async function is no plugin. Its error must not end the process.
  if (isPromise(plugin)) plugin.catch(() => {});
  const apply = (plugin as { apply?: unknown } | null | undefined)?.apply;
  // Every function inherits that apply, which is not webpack's.
  if (typeof apply !== 'function' || apply === Function.prototype.apply) {
    throw new Error('it is not a webpack plugin, because what it creates has no "apply" method. Set "export" to the name of the plugin');
  }
  return plugin;
}

export default class WebpackPluginsPlugin implements IHeftTaskPlugin<IWebpackPluginsPluginOptions> {
  public apply(session: IHeftTaskSession, heft: HeftConfiguration, { plugins: entries = [] }: IWebpackPluginsPluginOptions = {}): void {
    const { terminal } = session.logger;
    let hasWebpack = false;

    const findWebpack = (): Promise<string> => heft.rigPackageResolver.resolvePackageAsync('webpack', terminal);

    const load = async (entry: IWebpackPluginEntry): Promise<PluginFactory> => {
      const name = packageName(entry.package);
      if (name !== 'webpack') {
        try {
          return await loadPlugin(heft.buildFolderPath, entry.package, entry.export);
        } catch (error) {
          // Common with pnpm, when a package does not declare webpack.
          if (!/Cannot find (module|package) 'webpack['/]/.test(messageOf(error))) throw error;
          const help = isInstalled(heft.buildFolderPath, 'webpack') ? otherVersion(name, findWebpack) : installWebpack(findWebpack);
          throw new Error(`${messageOf(error)}. ${await help}`);
        }
      }
      // webpack's own plugins work only with the webpack that they belong
      // to, so ask Heft for it, as the webpack task does.
      let folder: string;
      try {
        folder = await findWebpack();
      } catch {
        throw new Error(`Heft cannot find the webpack of this build. ${FIND_VERSION}`);
      }
      return loadPlugin(folder, entry.package, entry.export, folder + entry.package.slice(name.length));
    };

    /** Does `work` for every entry, and fails with all that went wrong. */
    const forEachEntry = async <T>(work: (entry: IWebpackPluginEntry, index: number) => T | Promise<T>): Promise<T[]> => {
      const results: T[] = [];
      const problems: string[] = [];
      for (const [index, entry] of entries.entries()) {
        try {
          results.push(await work(entry, index));
        } catch (error) {
          problems.push(`Could not add "plugins[${index}]" (${label(entry)}) in config/heft.json: ${messageOf(error).replace(/\.$/, '')}.`);
        }
      }
      if (problems.length > 0) throw new Error(problems.join('\n'));
      return results;
    };

    if (entries.length > 0) {
      session.requestAccessToPluginByName(WEBPACK_PACKAGE, WEBPACK_PLUGIN, (webpack: IWebpackPluginAccessor) => {
        hasWebpack = true;
        // This hook runs inside the webpack task, once also in watch mode.
        // An error that is thrown here fails that task.
        webpack.hooks.onConfigure.tapPromise(PLUGIN_NAME, async (config) => {
          const configs = [config].flat();
          const classes = await forEachEntry(load);
          // Many plugins keep the compiler that they were applied to, so
          // each config gets its own.
          const added: unknown[][] = [];
          for (const _config of configs) added.push(await forEachEntry((entry, index) => create(classes[index]!, entry)));
          // Only now, so that an error leaves every config as it was. The
          // lists are new, because configs can share one.
          for (const [index, one] of configs.entries()) {
            one.plugins = [...(one.plugins ?? []), ...(added[index] as ConfigPlugins)];
          }
          const count = entries.length === 1 ? '1 webpack plugin' : `${entries.length} webpack plugins`;
          const where = configs.length === 1 ? '' : ` to each of ${configs.length} configs`;
          terminal.writeLine(`Added ${count}${where}: ${entries.map(label).join(', ')}`);
        });
      });
    }

    // Heft gives access before any task runs, or never. Watch mode uses
    // this hook too, because there is no runIncremental.
    let told = false;
    session.hooks.run.tapPromise(PLUGIN_NAME, async () => {
      if (told) return;
      told = true;
      if (entries.length === 0) {
        terminal.writeLine('Nothing to add. List webpack plugins in the "plugins" option of this task in config/heft.json.');
      } else if (!hasWebpack) {
        terminal.writeLine(
          `Nothing to add to: this phase has no webpack task (${WEBPACK_PACKAGE}). Add this task to the phase that runs webpack.`
        );
      }
    });
  }
}
