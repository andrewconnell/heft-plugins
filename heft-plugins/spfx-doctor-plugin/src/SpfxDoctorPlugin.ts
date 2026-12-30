import type { HeftConfiguration, IHeftTaskPlugin, IHeftTaskSession } from '@rushstack/heft';
import type { IWebpackPluginAccessor } from '@rushstack/heft-webpack5-plugin';
import { BundlePlugin } from './BundlePlugin.js';
import { parseIgnore, type IFinding } from './findings.js';
import { checkPackages } from './packages.js';
import { checkSass, SASS_FILES } from './sass.js';

export const PLUGIN_NAME: string = 'spfx-doctor-plugin';

// The plugin that runs webpack in SPFx's rig, since SPFx 1.22.
const WEBPACK_PACKAGE: string = '@rushstack/heft-webpack5-plugin';
const WEBPACK_PLUGIN: string = 'webpack5-plugin';

/** Every option is described in the JSON schema, which Heft checks. */
export interface ISpfxDoctorPluginOptions {
  strict?: boolean;
  ignore?: string[];
}

export default class SpfxDoctorPlugin implements IHeftTaskPlugin<ISpfxDoctorPluginOptions> {
  public apply(
    session: IHeftTaskSession,
    { buildFolderPath: root }: HeftConfiguration,
    options: ISpfxDoctorPluginOptions = {}
  ): void {
    const { hooks, logger } = session;
    const { strict = false } = options;
    const ignored = parseIgnore(options.ignore ?? []);
    let hasWebpack = false;

    /** Writes messages, or with "strict" returns them as errors. */
    const tell = (messages: string[]): Error[] => {
      if (!strict) {
        for (const message of messages) logger.terminal.writeWarningLine(message);
        return [];
      }
      // Heft reports some of these as webpack's, so say who found them.
      return messages.map((message) => new Error(`SPFx doctor, with the "strict" option: ${message}`));
    };

    /** Writes what was found, and returns the errors that fail the build. */
    const report = (subject: string, all: IFinding[]): Error[] => {
      const findings = all.filter(({ id }) => !ignored.has(id));
      const left = all.length - findings.length;
      const count = findings.length === 0 ? 'no findings' : findings.length === 1 ? '1 finding' : `${findings.length} findings`;
      logger.terminal.writeLine(`Checked ${subject}: ${count}${left > 0 ? `, and ${left} ignored` : ''}`);
      return tell(findings.map(({ id, problem, fix }) => `${id}: ${problem}. Fix: ${fix}.`));
    };

    const cannotCheck = (subject: string, reason: unknown): Error[] =>
      tell([`Could not check ${subject}: ${reason instanceof Error ? reason.message : String(reason)}`]);

    session.requestAccessToPluginByName(WEBPACK_PACKAGE, WEBPACK_PLUGIN, (webpack: IWebpackPluginAccessor) => {
      hasWebpack = true;
      // The project's own files change the config later, so `externals` is
      // what SPFx made of it.
      webpack.hooks.onConfigure.tap(PLUGIN_NAME, (config) => {
        for (const item of [config].flat()) {
          const plugin = new BundlePlugin({
            root,
            externals: [item.externals].flat().filter((external) => typeof external === 'string'),
            report: (findings, count) => report(count === 1 ? '1 bundle' : `${count} bundles`, findings),
            cannotCheck: (reason) => cannotCheck('the bundle', reason),
            webpackFailed: () => logger.terminal.writeLine('The bundles are not checked: webpack has errors')
          });
          // A new list, because configs can share one.
          item.plugins = [...(item.plugins ?? []), plugin];
        }
      });
    });

    const check = async (files: string[]): Promise<Error[]> => {
      const subject = `the packages and ${files.length} Sass ${files.length === 1 ? 'file' : 'files'}`;
      const errors = await Promise.all([checkPackages(root), checkSass(root, files)]).then(
        (findings) => report(subject, findings.flat()),
        (reason: unknown) => cannotCheck(subject, reason)
      );
      if (!hasWebpack) {
        logger.terminal.writeLine(
          `The bundle is not checked: this phase has no webpack task (${WEBPACK_PACKAGE}). Add this task to the phase that runs webpack.`
        );
      }
      return errors;
    };
    const globOptions = { cwd: root, absolute: true };

    hooks.run.tapPromise(PLUGIN_NAME, async ({ globAsync }) => {
      for (const error of await check(await globAsync(SASS_FILES, globOptions))) logger.emitError(error);
    });

    // Heft uses this hook in watch mode, which is how `heft start` runs. It
    // also runs when a task before this one does, so skip the work when no
    // file changed. The bundle has its own check, after each webpack run.
    let checked: string | undefined;
    let last: Error[] = [];
    hooks.runIncremental.tapPromise(PLUGIN_NAME, async ({ watchGlobAsync }) => {
      // Heft says only once that a file changed. Forget the last result
      // until this run is done, so that the next run checks again if this
      // one throws.
      const before = checked;
      checked = undefined;
      const sass = await watchGlobAsync(SASS_FILES, globOptions);
      const watched = [...sass, ...(await watchGlobAsync('package.json', globOptions))];
      const files = watched.map(([file]) => file).sort().join('\n');
      if (files !== before || watched.some(([, { changed }]) => changed)) last = await check([...sass.keys()]);
      checked = files;
      for (const error of last) logger.emitError(error);
    });
  }
}
