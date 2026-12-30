import { realpathSync } from 'node:fs';
import type { Compilation, Compiler, Module, Stats, WebpackError } from 'webpack';
import { checkBundles, readGraph, type IGraph } from './bundles.js';
import type { IFinding } from './findings.js';

export interface IBundlePluginOptions {
  root: string;
  /** What SPFx leaves out of the bundle, before the project changes that. */
  externals: string[];
  /** Reports the findings, and returns the errors that must fail the build. */
  report(findings: IFinding[], bundleCount: number): Error[];
  /** The same for a check that did not work. */
  cannotCheck(reason: unknown): Error[];
}

const NAME: string = 'heft-spfx-doctor-plugin';

/** The webpack plugin that checks the bundles after each build of one config. */
export class BundlePlugin {
  private readonly _options: IBundlePluginOptions;

  public constructor(options: IBundlePluginOptions) {
    this._options = options;
  }

  public apply(compiler: Compiler): void {
    let graph: IGraph | undefined;
    let webpackFailed = false;
    let lastHash: string | undefined;
    let lastErrors: Error[] = [];

    // Later, webpack joins modules, and who imports what is lost.
    compiler.hooks.thisCompilation.tap(NAME, (compilation: Compilation) => {
      graph = undefined;
      compilation.hooks.afterOptimizeDependencies.tap(NAME, (modules: Iterable<Module>) => {
        graph = readGraph(modules, compilation.moduleGraph);
      });
    });

    // Other plugins can add their own errors in this hook. Only an error of
    // webpack itself means that there are no bundles, so look before them.
    compiler.hooks.done.tap({ name: NAME, stage: -Infinity }, (stats) => {
      webpackFailed = stats.hasErrors();
    });

    // Heft's onEmitStats hook does not run in watch mode, and this one does.
    compiler.hooks.done.tap(NAME, (stats: Stats) => {
      if (webpackFailed || !graph) return;
      // In watch mode, webpack also runs when a file was saved without a
      // change. The findings are the same, and must still fail the build.
      if (stats.hash !== lastHash) {
        lastHash = stats.hash;
        lastErrors = this._check(stats.compilation, graph);
      }
      // Throwing here would stop the hook before Heft's own tap, and watch
      // mode would wait forever. Heft reports these errors.
      stats.compilation.errors.push(...(lastErrors as WebpackError[]));
    });
  }

  private _check(compilation: Compilation, graph: IGraph): Error[] {
    const { root, externals, report, cannotCheck } = this._options;
    try {
      // Webpack names files by their real path.
      return report(checkBundles(compilation, graph, realpathSync(root), externals), compilation.entrypoints.size);
    } catch (error) {
      return cannotCheck(error);
    }
  }
}
