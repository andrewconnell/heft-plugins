import * as path from 'node:path';
import type { HeftConfiguration, IHeftTaskPlugin, IHeftTaskSession } from '@rushstack/heft';
import type { IWebpackPluginAccessor } from '@rushstack/heft-webpack5-plugin';
import type { Compilation, Compiler } from 'webpack';
import { readBaseline, writeBaseline, type Baseline, type Mode } from './baseline.js';
import { formatBytes, report } from './report.js';
import { readSizes, type IAsset } from './sizes.js';

export const PLUGIN_NAME: string = 'bundle-size-plugin';

// The plugin that runs webpack in SPFx's rig, since SPFx 1.22.
const WEBPACK_PACKAGE: string = '@rushstack/heft-webpack5-plugin';
const WEBPACK_PLUGIN: string = 'webpack5-plugin';

/** Every option is described in the JSON schema, which Heft checks. */
export interface IBundleSizePluginOptions {
  limits?: Record<string, number>;
  baselineFile?: string;
  runIn?: 'production' | 'development' | 'all' | 'none';
}

export default class BundleSizePlugin implements IHeftTaskPlugin<IBundleSizePluginOptions> {
  public apply(
    session: IHeftTaskSession,
    { buildFolderPath: root }: HeftConfiguration,
    options: IBundleSizePluginOptions = {}
  ): void {
    const { hooks, logger, parameters } = session;
    const { baselineFile, runIn = 'production' } = options;
    const mode: Mode = parameters.production ? 'production' : 'development';
    // With --locales, a build does not have the files of the other locales.
    const isPartial = [...parameters.locales].length > 0;
    const limits = new Map(Object.entries(options.limits ?? {}));
    const print = (line: string): void => void logger.terminal.writeLine(line);

    let skipped: string | undefined = `Nothing to check: this phase has no webpack task (${WEBPACK_PACKAGE}). Add this task to the phase that runs webpack.`;
    let printed = '';

    /** Reports the sizes, and returns what must fail the build. */
    const check = (assets: IAsset[], hasErrors: boolean): string[] => {
      const { sizes, shared } = readSizes(assets, parameters.production);
      const errors: string[] = [];
      let baseline: Baseline | undefined;
      if (baselineFile !== undefined) {
        try {
          baseline = readBaseline(path.resolve(root, baselineFile));
        } catch (error) {
          errors.push(
            `Could not read the baseline ${baselineFile}: ${message(error)}. ` +
              'It is the "baselineFile" option in config/heft.json. Restore the file from Git, or delete it and build again to save the sizes of today.'
          );
        }
      }
      const before = baseline?.[mode];

      const lines = [`Bundle sizes in bytes, ${mode} build:`, ...report(sizes, limits, before)];
      for (const [name, files] of shared) {
        lines.push(`  ${name} is the name of ${files.length} files, and has the size of all of them: ${files.join(', ')}`);
      }
      if (before && !isPartial) {
        for (const [name, size] of before) {
          if (!sizes.has(name)) lines.push(`  ${name} is in the baseline with ${formatBytes(size)}, and is no longer in the build`);
        }
      }

      for (const [name, limit] of limits) {
        const size = sizes.get(name);
        if (size !== undefined && size > limit) {
          errors.push(
            `The bundle "${name}" has ${formatBytes(size)} bytes, which is ${formatBytes(size - limit)} over its limit of ${formatBytes(limit)}. ` +
              'Make it smaller, or raise its limit in the "limits" option in config/heft.json.'
          );
        } else if (size === undefined && isPartial) {
          lines.push(`  ${name} has a limit, and is not in this build with --locales`);
        } else if (size === undefined) {
          errors.push(
            `The "limits" option in config/heft.json names "${name}", and this ${mode} build has no such bundle. ` +
              `Its bundles are: ${[...sizes.keys()].sort().join(', ') || 'none'}.`
          );
        }
      }

      // Watch mode compiles again after changes that leave every size as it was.
      const text = lines.join('\n');
      if (text !== printed) lines.forEach(print);
      printed = text;

      // Only sizes that pass are worth comparing with, and only all of them.
      if (baselineFile !== undefined && baseline && !before && errors.length === 0) {
        if (isPartial || hasErrors) {
          const reason = isPartial ? 'only some locales' : 'errors';
          print(`Did not save the baseline ${baselineFile}, because this build has ${reason}`);
        } else {
          try {
            writeBaseline(path.resolve(root, baselineFile), { ...baseline, [mode]: sizes });
            print(`Saved the ${mode} sizes in ${baselineFile}. Commit this file: later builds compare with it and do not change it`);
          } catch (error) {
            errors.push(
              `Could not write the baseline ${baselineFile}: ${message(error)}. ` +
                'Set the "baselineFile" option in config/heft.json to a file that the build can write to.'
            );
          }
        }
      }
      return errors;
    };

    session.requestAccessToPluginByName(WEBPACK_PACKAGE, WEBPACK_PLUGIN, (webpack: IWebpackPluginAccessor) => {
      if (runIn === 'none') {
        skipped = 'Turned off: the "runIn" option is "none".';
        return;
      }
      if (webpack.parameters.isServeMode) {
        skipped = 'Skipped: "heft start" adds the code of the dev server to the bundles.';
        return;
      }
      if (runIn !== 'all' && runIn !== mode) {
        skipped = `Skipped: this is a ${mode} build, and the "runIn" option is "${runIn}".`;
        return;
      }
      skipped = undefined;

      webpack.hooks.onConfigure.tap(PLUGIN_NAME, (config) => {
        const configs = [config].flat();
        // One config is one compiler. The check needs the result of each, so
        // one that compiles again or failed has none.
        const results = new Map<object, Compilation>();
        const written = new WeakSet<Compilation>();
        const added = new WeakSet<Error>();

        for (const one of configs) {
          const plugin = {
            apply: ({ hooks: compiler }: Compiler): void => {
              compiler.compile.tap(PLUGIN_NAME, () => void results.delete(one));
              // webpack skips this hook when an error keeps it from writing
              // files. Look before other plugins add errors, here or in
              // "done": those do not mean that files are missing. One is
              // webpack's own, for "performance.hints". The stats also know the
              // errors of child compilations.
              compiler.afterEmit.tap({ name: PLUGIN_NAME, stage: Number.MIN_SAFE_INTEGER }, (compilation) => {
                if (!compilation.getStats().hasErrors()) written.add(compilation);
              });
              // Heft taps this hook later than plugins do, and reports the
              // errors it finds. The accessor's onEmitStats would be simpler,
              // but does not run in watch mode.
              compiler.done.tap(PLUGIN_NAME, ({ compilation }) => {
                if (written.has(compilation)) results.set(one, compilation);
                else if (compilation.errors.length === 0) {
                  // Heft shows the errors of the compilation itself, but lets a
                  // build pass that only has these. A limit must not.
                  const reason = whyNotChecked(compilation);
                  if (limits.size > 0) {
                    const text = `Did not check the bundle sizes, so the "limits" option in config/heft.json has no effect: ${reason}`;
                    compilation.errors.push(new Error(text) as Compilation['errors'][number]);
                  } else print(`Did not check the bundle sizes: ${reason}`);
                }
                const all = [...results.values()];
                // In watch mode, a config that did not change keeps its old result.
                for (const result of all) {
                  result.errors = result.errors.filter((error) => !added.has(error));
                }
                if (results.size < configs.length) return;
                const assets = all.flatMap((result) => result.getAssets());
                const hasErrors = all.some((result) => result.getStats().hasErrors());
                for (const text of check(assets, hasErrors)) {
                  const error = new Error(text) as Compilation['errors'][number];
                  added.add(error);
                  compilation.errors.push(error);
                }
              });
            }
          };
          // A new list, because configs can share one.
          one.plugins = [...(one.plugins ?? []), plugin];
        }
      });
    });

    // Heft gives access before any task runs, or never. Watch mode uses
    // this hook too, because there is no runIncremental.
    hooks.run.tapPromise(PLUGIN_NAME, async () => {
      if (skipped) print(skipped);
      skipped = undefined;
    });
  }
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Why webpack did not finish, when the compilation itself has no errors. */
function whyNotChecked(compilation: Compilation): string {
  const errors = ({ children }: Compilation): Error[] => children.flatMap((child) => [...child.errors, ...errors(child)]);
  const [error] = errors(compilation);
  return error
    ? `a child compilation of webpack has an error, which Heft does not report: ${message(error)}`
    : 'webpack did not write the files, and gives no error';
}
