import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import * as path from 'node:path';
import type { HeftConfiguration, IHeftTaskSession } from '@rushstack/heft';
import type { IWebpackPluginAccessor } from '@rushstack/heft-webpack5-plugin';
import type { Compiler } from 'webpack';
import BundleAnalyzerPlugin, { type IBundleAnalyzerPluginOptions } from './BundleAnalyzerPlugin.js';
import { withFakeHeft, type IFakeHeft } from './fakeHeft.spec.util.js';

const load = createRequire(import.meta.url);

interface IWebpackTask {
  accessor: IWebpackPluginAccessor;
  apply(session: IHeftTaskSession, configuration: HeftConfiguration, options?: object): void;
}

export interface IProject {
  heft: IFakeHeft;
  accessor: IWebpackPluginAccessor;
  /** What the webpack task reported in the last build or round. */
  errors: string[];
  /** Runs the real webpack task on the project's webpack.config.js. */
  build(): Promise<void>;
  /** The same in watch mode. Later calls wait for a change first. */
  watch(): Promise<void>;
  /** The names in a folder of the project. */
  list(folder: string): string[];
  /** The bundles in a report, with the paths of the modules in each. */
  report(file: string): Record<string, string[]>;
}

interface IChartItem {
  label: string;
  path?: string;
  groups?: IChartItem[];
}

function modules(items: IChartItem[] = []): string[] {
  return items.flatMap((item) => (item.groups ? modules(item.groups) : [item.path ?? item.label]));
}

/** A project with Microsoft's own webpack task, and this plugin. */
export async function withWebpack(
  files: Record<string, string>,
  use: (project: IProject) => Promise<void>,
  { options, production = false }: { options?: IBundleAnalyzerPluginOptions; production?: boolean } = {}
): Promise<void> {
  const Webpack5Plugin = load('@rushstack/heft-webpack5-plugin/lib/Webpack5Plugin').default as new () => IWebpackTask;
  const task = new Webpack5Plugin();
  const parameters = { production, watch: false, getFlagParameter: () => ({ value: false }) };
  let run: (() => Promise<void>) | undefined;
  let runIncremental: ((options: { requestRun: () => void }) => Promise<void>) | undefined;
  let changed: (() => void) | undefined;
  let nextChange: Promise<void> | undefined;
  const compilers: Compiler[] = [];
  const errors: string[] = [];
  const quiet = (): void => {};
  const session = {
    parameters,
    hooks: {
      run: { tapPromise: (_name: string, callback: typeof run) => (run = callback) },
      runIncremental: { tapPromise: (_name: string, callback: typeof runIncremental) => (runIncremental = callback) }
    },
    logger: {
      emitError: (error: Error) => errors.push(error.message),
      emitWarning: quiet,
      terminal: { writeLine: quiet, writeVerboseLine: quiet, writeDebugLine: quiet }
    }
  } as unknown as IHeftTaskSession;
  const accessors = {
    get '@rushstack/heft-webpack5-plugin/webpack5-plugin'(): object {
      return task.accessor;
    }
  };
  await withFakeHeft(
    new BundleAnalyzerPlugin(),
    options,
    files,
    async (heft) => {
      const configuration = {
        buildFolderPath: heft.root,
        rigPackageResolver: { resolvePackageAsync: async () => load.resolve('webpack') }
      } as unknown as HeftConfiguration;
      task.apply(session, configuration);
      // Collects the compilers, so that a test in watch mode can end.
      task.accessor.hooks.onConfigure.tap('test', (config) => {
        for (const item of [config].flat()) {
          item.plugins = [...(item.plugins ?? []), { apply: (compiler: Compiler) => void compilers.push(compiler) }];
        }
      });
      try {
        await use({
          heft,
          accessor: task.accessor,
          errors,
          build: async () => {
            errors.length = heft.lines.length = 0;
            await run?.();
          },
          watch: async () => {
            parameters.watch = true;
            await nextChange;
            nextChange = new Promise((resolve) => (changed = resolve));
            errors.length = heft.lines.length = 0;
            await runIncremental?.({ requestRun: () => changed?.() });
          },
          list: (folder) => {
            const full = path.join(heft.root, folder);
            return existsSync(full) ? readdirSync(full).sort() : [];
          },
          report: (file) => {
            const html = readFileSync(path.join(heft.root, file), 'utf-8');
            const data = JSON.parse(/window\.chartData = (.*);$/m.exec(html)![1]!) as IChartItem[];
            return Object.fromEntries(data.map(({ label, groups }) => [label, modules(groups).sort()]));
          }
        });
      } finally {
        for (const { watching } of compilers) await new Promise<void>((resolve) => (watching ? watching.close(() => resolve()) : resolve()));
      }
    },
    { accessors, production }
  );
}
