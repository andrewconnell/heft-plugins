import { rm } from 'node:fs/promises';
import * as path from 'node:path';
import type { HeftConfiguration, IHeftTaskPlugin, IHeftTaskSession } from '@rushstack/heft';
import type { IWebpackPluginAccessor } from '@rushstack/heft-webpack5-plugin';
import { ReportPlugin } from './ReportPlugin.js';

export const PLUGIN_NAME: string = 'bundle-analyzer-plugin';

// The plugin that runs webpack in SPFx's rig, since SPFx 1.22.
const WEBPACK_PACKAGE: string = '@rushstack/heft-webpack5-plugin';
const WEBPACK_PLUGIN: string = 'webpack5-plugin';

const DEFAULT_FILE: string = 'temp/bundle-analyzer/report.html';

/** Every option is described in the JSON schema, which Heft checks. */
export interface IBundleAnalyzerPluginOptions {
  outputFile?: string;
  runIn?: 'production' | 'development' | 'all' | 'none';
}

/**
 * The report of one config in a list. The number keeps the names apart when
 * configs have the same name or none.
 */
function numbered(file: string, index: number, configName: string = ''): string {
  const { dir, name, ext } = path.parse(file);
  const label = configName.replace(/[^\w-]+/g, '-').replace(/^-+|-+$/g, '');
  return path.join(dir, `${name}.${index + 1}${label && `-${label}`}${ext}`);
}

export default class BundleAnalyzerPlugin implements IHeftTaskPlugin<IBundleAnalyzerPluginOptions> {
  public apply(
    session: IHeftTaskSession,
    { buildFolderPath: root }: HeftConfiguration,
    options: IBundleAnalyzerPluginOptions = {}
  ): void {
    const { hooks, logger, parameters } = session;
    const { outputFile = DEFAULT_FILE, runIn = 'production' } = options;
    const build = parameters.production ? 'production' : 'development';
    const isWanted = runIn === 'all' || runIn === build;
    let hasWebpack = false;

    const nameOf = (file: string): string => path.relative(root, file).replaceAll('\\', '/');
    const cannotWrite = (file: string, error: unknown): Error =>
      new Error(
        `Could not write ${nameOf(file)}: ${error instanceof Error ? error.message : String(error)}. ` +
          `The "outputFile" option is "${outputFile}". In config/heft.json, set it to a file that the build can write to.`
      );

    session.requestAccessToPluginByName(WEBPACK_PACKAGE, WEBPACK_PLUGIN, (webpack: IWebpackPluginAccessor) => {
      hasWebpack = true;
      if (!isWanted) return;

      // An error that is thrown here fails the webpack task.
      webpack.hooks.onConfigure.tapPromise(PLUGIN_NAME, async (config) => {
        const configs = Array.isArray(config) ? config : [config];
        const file = path.resolve(root, outputFile);
        const files = configs.length === 1 ? [file] : configs.map(({ name }, index) => numbered(file, index, name));

        // A build that gets no further must not leave the report of an
        // earlier one.
        for (const old of new Set([file, ...files])) {
          await rm(old, { force: true }).catch((error: unknown) => {
            throw cannotWrite(old, error);
          });
        }
        configs.forEach((item, index) => {
          const report = new ReportPlugin({
            file: files[index]!,
            name: nameOf(files[index]!),
            writeLine: (text) => logger.terminal.writeLine(text),
            writeWarningLine: (text) => logger.terminal.writeWarningLine(text),
            cannotWrite: (error) => cannotWrite(files[index]!, error)
          });
          // A new list, because configs can share one.
          item.plugins = [...(item.plugins ?? []), report];
        });
      });
    });

    // Heft gives access before any task runs, or never. Watch mode uses
    // this hook too, because there is no runIncremental.
    let told = false;
    hooks.run.tapPromise(PLUGIN_NAME, async () => {
      if (!told && !hasWebpack) {
        logger.terminal.writeLine(
          `No report: this phase has no webpack task (${WEBPACK_PACKAGE}). Add this task to the phase that runs webpack.`
        );
      } else if (!told && !isWanted) {
        const reason = runIn === 'none' ? '' : `this is a ${build} build, and `;
        logger.terminal.writeLine(`No report: ${reason}the "runIn" option is "${runIn}"`);
      }
      told = true;
    });
  }
}
