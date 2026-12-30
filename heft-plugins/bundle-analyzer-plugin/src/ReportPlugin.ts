import { existsSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import type { Compiler, Stats, WebpackError } from 'webpack';
import { writeReport } from './writeReport.js';

const TAP_NAME: string = 'heft-bundle-analyzer-plugin';

export interface IReportPluginOptions {
  /** The full path of the report. */
  file: string;
  writeLine(text: string): void;
  writeWarningLine(text: string): void;
  /** Turns the reason why the file cannot be written into an error for the user. */
  cannotWrite(reason: unknown): Error;
  /** How messages name the report. */
  name: string;
}

/** The webpack plugin that writes a report after each build of one config. */
export class ReportPlugin {
  private readonly _options: IReportPluginOptions;
  private _reported: string | undefined;

  public constructor(options: IReportPluginOptions) {
    this._options = options;
  }

  public apply(compiler: Compiler): void {
    // Heft's onEmitStats hook does not run in watch mode, and this one does.
    // By then, webpack's size limits and other plugins can have added errors
    // about bundles that are fine, and the report matters most then. So look
    // for errors right after the bundles are written. Webpack skips afterEmit
    // when it writes none because of errors.
    let webpackFailed = true;
    compiler.hooks.compile.tap(TAP_NAME, () => {
      webpackFailed = true;
    });
    compiler.hooks.afterEmit.tap({ name: TAP_NAME, stage: Number.MIN_SAFE_INTEGER }, (compilation) => {
      webpackFailed = compilation.getStats().hasErrors();
    });
    compiler.hooks.done.tapPromise(TAP_NAME, async (stats) => {
      if (webpackFailed) {
        // The bundles are missing or incomplete.
        this._options.writeLine(`Did not write ${this._options.name}: webpack has errors`);
        return;
      }
      await this._report(stats, compiler);
    });
  }

  private async _report(stats: Stats, compiler: Compiler): Promise<void> {
    const { file, name, writeLine, writeWarningLine, cannotWrite } = this._options;
    // In watch mode, webpack also runs when a file was saved without a change.
    if (stats.hash === this._reported && existsSync(file)) return;
    this._reported = undefined;

    let messages: string[];
    try {
      await rm(file, { force: true });
      messages = await writeReport(stats, compiler, file);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).syscall) {
        // Throwing here would stop the hook before Heft's own tap, and
        // watch mode would wait forever. Heft reports these errors.
        stats.compilation.errors.push(cannotWrite(error) as WebpackError);
        return;
      }
      messages = [String(error)];
    }
    // The bundles are fine when the analyzer has a problem with them.
    for (const message of messages) writeWarningLine(message);
    if (!existsSync(file)) {
      writeWarningLine(`Did not write ${name}: webpack-bundle-analyzer could not read the bundles`);
      return;
    }
    this._reported = stats.hash;
    writeLine(`Wrote ${name}`);
  }
}
