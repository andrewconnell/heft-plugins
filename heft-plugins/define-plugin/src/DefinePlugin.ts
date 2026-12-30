import type { HeftConfiguration, IHeftTaskPlugin, IHeftTaskSession } from '@rushstack/heft';
import type { IWebpackPluginAccessor } from '@rushstack/heft-webpack5-plugin';
import EnvironmentValuesPlugin, { findConflicts } from './EnvironmentValuesPlugin.js';
import { DEFAULT_PREFIX, listNames, readValues, type IDefinePluginOptions } from './values.js';

export const PLUGIN_NAME: string = 'define-plugin';

// The plugin that runs webpack in SPFx's rig, since SPFx 1.22.
const WEBPACK_PACKAGE: string = '@rushstack/heft-webpack5-plugin';
const WEBPACK_PLUGIN: string = 'webpack5-plugin';

export default class DefinePlugin implements IHeftTaskPlugin<IDefinePluginOptions> {
  public apply(
    session: IHeftTaskSession,
    { buildFolderPath: root }: HeftConfiguration,
    options: IDefinePluginOptions = {}
  ): void {
    const { hooks, logger } = session;
    const { prefix = DEFAULT_PREFIX, envFile } = options;
    let hasWebpack = false;

    session.requestAccessToPluginByName(WEBPACK_PACKAGE, WEBPACK_PLUGIN, (webpack: IWebpackPluginAccessor) => {
      hasWebpack = true;
      let mine: EnvironmentValuesPlugin | undefined;
      let hidden = new Set<string>();

      // These hooks run inside the webpack task. An error that is thrown
      // here fails that task. Do not use this task's own emitError: Heft
      // clears a task's errors when the task starts, which can be later.
      //
      // The variables are read here and not in apply(), so that a task that
      // sets variables can run before webpack.
      webpack.hooks.onConfigure.tapPromise(PLUGIN_NAME, async (config) => {
        const { values, fileOnly, unusable, unusableInFile } = readValues(root, options);
        hidden = fileOnly;
        const names = [...values.keys()];
        const unset = names.filter((name) => values.get(name) === undefined);
        const set = names.filter((name) => !unset.includes(name));
        const { terminal } = logger;
        terminal.writeLine(
          set.length > 0
            ? `The code gets ${listNames(set, fileOnly, envFile)}`
            : `No values for the code: no variable starts with "${prefix}"${options.map ? ', and none in "map" is set' : ''}.`
        );
        if (unset.length > 0) {
          const list = unset.map((name) => `${name} (${options.map?.[name]})`).join(', ');
          terminal.writeLine(`Undefined in the code, because the variable in "map" is not set: ${list}`);
        }
        if (unusable.length > 0) {
          terminal.writeLine(`Skipped, because code cannot use these names: ${unusable.join(', ')}. Name them in "map".`);
        }
        if (unusableInFile > 0) {
          terminal.writeLine(
            `Skipped ${unusableInFile} ${unusableInFile === 1 ? 'entry' : 'entries'} of ${envFile} that ` +
              `${unusableInFile === 1 ? 'starts' : 'start'} with "${prefix}" and ${unusableInFile === 1 ? 'is' : 'are'} not NAME=value. Check the file.`
          );
        }

        mine = undefined;
        if (names.length === 0) return;
        mine = new EnvironmentValuesPlugin(values);
        for (const one of Array.isArray(config) ? config : [config]) (one.plugins ??= []).push(mine);
      });

      // After the project's own files changed the config. This only reads it.
      webpack.hooks.onAfterConfigure.tapPromise({ name: PLUGIN_NAME, stage: Number.MAX_SAFE_INTEGER }, async (config) => {
        if (!mine) return;
        const added = mine;
        const conflicts = new Set((Array.isArray(config) ? config : [config]).flatMap((one) => findConflicts(one, added)));
        if (conflicts.size > 0) {
          throw new Error(
            `heft-define-plugin and another webpack plugin both set ${listNames([...conflicts], hidden, envFile)}. ` +
              'Use another name in "map" or another "prefix", or remove the name from the other plugin. SPFx itself sets DEBUG and process.env.NODE_ENV.'
          );
        }
      });
    });

    // Heft gives access before any task runs, or never. Watch mode uses
    // this hook too, because there is no runIncremental.
    let told = false;
    hooks.run.tapPromise(PLUGIN_NAME, async () => {
      if (!hasWebpack && !told) {
        logger.terminal.writeLine(
          `Nothing to do: this phase has no webpack task (${WEBPACK_PACKAGE}). Add this task to the phase that runs webpack.`
        );
      }
      told = true;
    });
  }
}
