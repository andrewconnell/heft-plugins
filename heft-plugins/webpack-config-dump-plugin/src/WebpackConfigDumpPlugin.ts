import { mkdir, rm, writeFile } from 'node:fs/promises';
import * as path from 'node:path';
import type { HeftConfiguration, IHeftTaskPlugin, IHeftTaskSession } from '@rushstack/heft';
import type { IWebpackPluginAccessor } from '@rushstack/heft-webpack5-plugin';
import { toJson } from './toJson.js';

export const PLUGIN_NAME: string = 'webpack-config-dump-plugin';

// The plugin that runs webpack in SPFx's rig, since SPFx 1.22.
const WEBPACK_PACKAGE: string = '@rushstack/heft-webpack5-plugin';
const WEBPACK_PLUGIN: string = 'webpack5-plugin';

const DEFAULT_FOLDER: string = 'temp/webpack/config';

/** Every option is described in the JSON schema, which Heft checks. */
export interface IWebpackConfigDumpPluginOptions {
  outputFolder?: string;
}

export default class WebpackConfigDumpPlugin implements IHeftTaskPlugin<IWebpackConfigDumpPluginOptions> {
  public apply(
    session: IHeftTaskSession,
    { buildFolderPath: root }: HeftConfiguration,
    options: IWebpackConfigDumpPluginOptions = {}
  ): void {
    const { hooks, logger, parameters } = session;
    const { outputFolder = DEFAULT_FOLDER } = options;
    let hasWebpack = false;

    session.requestAccessToPluginByName(WEBPACK_PACKAGE, WEBPACK_PLUGIN, (webpack: IWebpackPluginAccessor) => {
      hasWebpack = true;
      // Each kind of build has its own file, so that two can be compared.
      const mode = `${parameters.production ? '' : '.dev'}${webpack.parameters.isServeMode ? '.serve' : ''}`;
      const file = path.resolve(root, outputFolder, `webpack${mode}.json`);
      const name = path.relative(root, file).replaceAll('\\', '/');

      // These hooks run inside the webpack task. An error that is thrown
      // here fails that task. Do not use this task's own emitError: Heft
      // clears a task's errors when the task starts, which can be later.
      const change = async (work: () => Promise<void>): Promise<void> => {
        try {
          await work();
        } catch (error) {
          const reason = error instanceof Error ? error.message : String(error);
          throw new Error(
            `Could not write ${name}: ${reason}. The "outputFolder" option is "${outputFolder}". ` +
              'In config/heft.json, set it to a folder that the build can write to.'
          );
        }
      };

      // Before there is a config, so that a build that gets no further does
      // not leave the file of an earlier one. Returning nothing lets the
      // next tap load the config.
      webpack.hooks.onLoadConfiguration.tapPromise({ name: PLUGIN_NAME, stage: Number.MIN_SAFE_INTEGER }, async () => {
        await change(() => rm(file, { force: true }));
        return undefined as never;
      });

      // Runs after every onConfigure tap is done, which is where plugins and
      // SPFx's own customization files change the config. The stage only
      // starts this tap after the others of this hook: Heft does not wait
      // for them, so a change that one makes after an await is not seen.
      webpack.hooks.onAfterConfigure.tapPromise({ name: PLUGIN_NAME, stage: Number.MAX_SAFE_INTEGER }, async (config) => {
        const text = toJson(config);
        await change(async () => {
          await mkdir(path.dirname(file), { recursive: true });
          await writeFile(file, text);
        });
        logger.terminal.writeLine(`Wrote ${name}`);
      });
    });

    // Heft gives access before any task runs, or never. Watch mode uses
    // this hook too, because there is no runIncremental.
    let told = false;
    hooks.run.tapPromise(PLUGIN_NAME, async () => {
      if (!hasWebpack && !told) {
        logger.terminal.writeLine(
          `Nothing to write: this phase has no webpack task (${WEBPACK_PACKAGE}). Add this task to the phase that runs webpack.`
        );
      }
      told = true;
    });
  }
}
