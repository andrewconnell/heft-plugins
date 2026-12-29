import { readFileSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { HeftConfiguration, IHeftTaskPlugin, IHeftTaskSession } from '@rushstack/heft';
import stylelint, { type LinterResult } from 'stylelint';
import bundledConfig from './bundledConfig.js';

export const PLUGIN_NAME: string = 'stylelint-plugin';

const DEFAULT_FILES: string[] = ['src/**/*.scss'];

// The names that Stylelint looks for, in its order. The plugin looks only
// in the project folder, so that a build does not depend on what is above.
const EXTENSIONS: string[] = ['json', 'yaml', 'yml', 'js', 'ts', 'cjs', 'mjs'];
const CONFIG_FILES: string[] = [
  'package.json',
  ...['.stylelintrc', '.config/stylelintrc'].flatMap((name) => [name, ...EXTENSIONS.map((extension) => `${name}.${extension}`)]),
  ...['js', 'ts', 'cjs', 'mjs'].map((extension) => `stylelint.config.${extension}`)
];

// Files that change the result, and are not the config.
const OTHER_SETTINGS: string[] = ['.stylelintignore', 'stylelint-suppressions.json'];

const PLUGIN_FOLDER: string = path.dirname(fileURLToPath(import.meta.url));

/** Every option is described in the JSON schema, which Heft checks. */
export interface IStylelintPluginOptions {
  files?: string[];
  configFile?: string;
  failOn?: 'error' | 'warning' | 'never';
}

interface IProblems {
  errors: string[];
  warnings: string[];
}

function readJson(file: string): Record<string, unknown> {
  return JSON.parse(readFileSync(file, 'utf-8')) as Record<string, unknown>;
}

function isFile(file: string): boolean {
  return statSync(file, { throwIfNoEntry: false })?.isFile() ?? false;
}

/** Returns the config's path, or undefined when the project has none. */
function findConfig(root: string, configFile: string | undefined): string | undefined {
  if (configFile) {
    const file = path.resolve(root, configFile);
    if (!isFile(file)) {
      throw new Error(`The "configFile" option is "${configFile}", and ${file} is not a file. Fix the path in config/heft.json.`);
    }
    return file;
  }
  return CONFIG_FILES.map((name) => path.join(root, name)).find(
    (file) => isFile(file) && (path.basename(file) !== 'package.json' || 'stylelint' in readJson(file))
  );
}

/** Sorts what Stylelint found by whether it fails the build. */
function sort({ results }: LinterResult, root: string, failOn: IStylelintPluginOptions['failOn']): IProblems {
  // The same for every file, so report each one once.
  const invalid = new Set(results.flatMap((result) => result.invalidOptionWarnings.map(({ text }) => text)));
  const found = [
    ...[...invalid].map((text) => ({ severity: 'error', message: `Stylelint config: ${text}` })),
    ...results.flatMap(({ source, warnings, parseErrors }) => {
      const at = ({ line, column, text }: { line: number; column: number; text: string }): string =>
        `${path.relative(root, source ?? '').replaceAll('\\', '/')}:${line}:${column} - ${text}`;
      // Each rule that meets a bad selector reports it again, some with
      // more detail. Keep the longest message for each position.
      const unparsed = new Map<string, string>();
      for (const error of parseErrors) {
        const position = `${error.line}:${error.column}`;
        if (at(error).length > (unparsed.get(position) ?? '').length) unparsed.set(position, at(error));
      }
      return [
        ...[...unparsed.values()].map((message) => ({ severity: 'error', message })),
        ...warnings.map((warning) => ({ severity: warning.severity, message: at(warning) }))
      ];
    })
  ];
  const fails = ({ severity }: { severity: string }): boolean =>
    failOn === 'warning' || (failOn === 'error' && severity === 'error');
  return {
    errors: found.filter((problem) => fails(problem)).map(({ message }) => message),
    warnings: found.filter((problem) => !fails(problem)).map(({ message }) => message)
  };
}

export default class StylelintPlugin implements IHeftTaskPlugin<IStylelintPluginOptions> {
  public apply(
    { hooks, logger }: IHeftTaskSession,
    { buildFolderPath: root }: HeftConfiguration,
    options: IStylelintPluginOptions = {}
  ): void {
    const { files = DEFAULT_FILES, configFile, failOn = 'error' } = options;
    const globOptions = { cwd: root, absolute: true };

    const check = async (found: string[]): Promise<IProblems> => {
      const config = findConfig(root, configFile);
      if (found.length === 0) {
        logger.terminal.writeLine(`No files match ${files.map((glob) => `"${glob}"`).join(', ')}. Nothing to check.`);
        return { errors: [], warnings: [] };
      }

      const result = await stylelint.lint({
        cwd: root,
        files: found,
        // .stylelintignore can leave nothing to check
        allowEmptyInput: true,
        ...(config ? { configFile: config } : { config: bundledConfig, configBasedir: PLUGIN_FOLDER })
      });

      const { version } = readJson(createRequire(import.meta.url).resolve('stylelint/package.json'));
      const checkedCount = result.results.filter(({ ignored }) => !ignored).length;
      const count = checkedCount === 1 ? '1 file' : `${checkedCount} files`;
      const source = config
        ? path.relative(root, config)
        : 'the bundled config, because the project has no Stylelint config';
      logger.terminal.writeLine(`Stylelint ${version}: checked ${count} with ${source}`);
      return sort(result, root, failOn);
    };

    const report = ({ errors, warnings }: IProblems): void => {
      // An error fails the task. A warning does not.
      for (const message of errors) logger.emitError(new Error(message));
      for (const message of warnings) logger.emitWarning(new Error(message));
    };

    hooks.run.tapPromise(PLUGIN_NAME, async ({ globAsync }) => {
      report(await check(await globAsync(files, globOptions)));
    });

    // Heft uses this hook in watch mode, which is how `heft start` runs.
    // It runs again when a watched file changes, and also when a task
    // before this one does, so skip the work when no file changed.
    let checked: string | undefined;
    let last: IProblems = { errors: [], warnings: [] };
    hooks.runIncremental.tapPromise(PLUGIN_NAME, async ({ watchGlobAsync }) => {
      // Heft says only once that a file changed. Forget the last result
      // until this run is done, so that the next run checks again if this
      // one throws.
      const before = checked;
      checked = undefined;
      const found = await watchGlobAsync(files, globOptions);
      const settings = await watchGlobAsync(
        [...(configFile ? [configFile.replaceAll('\\', '/')] : CONFIG_FILES), ...OTHER_SETTINGS],
        { ...globOptions, dot: true }
      );
      const watched = [...found, ...settings];
      const list = watched.map(([file]) => file).sort().join('\n');
      if (list !== before || watched.some(([, { changed }]) => changed)) {
        last = await check([...found.keys()]);
      }
      checked = list;
      report(last);
    });
  }
}
