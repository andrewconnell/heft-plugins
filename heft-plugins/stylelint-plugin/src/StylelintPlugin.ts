import * as path from 'node:path';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import type {
  HeftConfiguration,
  IHeftTaskSession,
  IHeftTaskPlugin,
} from '@rushstack/heft';
import stylelint from 'stylelint';

const require = createRequire(import.meta.url);

export const PLUGIN_NAME: 'stylelint-plugin' = 'stylelint-plugin';

export interface IStylelintPluginOptions { }

export default class StylelintPlugin implements IHeftTaskPlugin<IStylelintPluginOptions> {
  public apply(taskSession: IHeftTaskSession, heftConfiguration: HeftConfiguration, options: IStylelintPluginOptions): void {
    taskSession.hooks.run.tapPromise({
      name: PLUGIN_NAME,
      stage: Number.MIN_SAFE_INTEGER
    }, async () => {
      // output version of stylelint (resolve from plugin's own dependencies)
      const stylelintPkgPath = require.resolve('stylelint/package.json');
      const stylelintPkg = JSON.parse(readFileSync(stylelintPkgPath, 'utf-8'));
      taskSession.logger.terminal.writeLine(`Using Stylelint version ${stylelintPkg.version}`)
      if (taskSession.parameters.verbose) {
        taskSession.logger.terminal.writeVerboseLine(`path ${heftConfiguration.buildFolderPath}`)
      }

      // run stylelint on SCSS & CSS files using Node.js API
      if (taskSession.parameters.verbose) {
        taskSession.logger.terminal.writeVerboseLine('linting...');
      }
      // Resolve the plugin's package directory to use as configBasedir
      // This allows stylelint to find configs/plugins bundled with the plugin
      const pluginPackageDir = path.dirname(require.resolve('@andrewconnell/heft-stylelint-plugin/package.json'));
      const result = await stylelint.lint({
        files: 'src/**/*.scss',
        configFile: path.join(heftConfiguration.buildFolderPath, '.stylelintrc'),
        configBasedir: pluginPackageDir,
        cwd: heftConfiguration.buildFolderPath
      });

      if (taskSession.parameters.verbose) {
        taskSession.logger.terminal.writeVerboseLine(`results: ${JSON.stringify(result)}`);
      }

      // process results
      if (result.errored || result.results.some(r => r.warnings.length > 0)) {
        for (const fileResult of result.results) {
          if (fileResult.warnings.length > 0 && fileResult.source) {
            for (const warning of fileResult.warnings) {
              const relativePath = path.relative(heftConfiguration.buildFolderPath, fileResult.source);
              const formattedWarning = `${relativePath}:${warning.line}:${warning.column} - (${warning.rule}) ${warning.text}`;
              taskSession.logger.terminal.writeWarningLine(formattedWarning);
            }
          }
        }
      }
    });
  }
}
