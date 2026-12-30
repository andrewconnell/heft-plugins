import { readFileSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import * as path from 'node:path';
import { pathToFileURL } from 'node:url';
import { Worker } from 'node:worker_threads';
import type { HeftConfiguration, IHeftTaskPlugin, IHeftTaskSession } from '@rushstack/heft';
import type { ILintedFile, ILintRequest, LintReply } from './lintWorker.js';

export const PLUGIN_NAME: string = 'eslint-plugin';

// The names that ESLint looks for, in its order. The plugin looks only in
// the project folder, as the SPFx lint task does.
const FLAT_CONFIGS: string[] = ['js', 'mjs', 'cjs', 'ts', 'mts', 'cts'].map((extension) => `eslint.config.${extension}`);
const OLD_CONFIGS: string[] = [
  ...['.js', '.cjs', '.yaml', '.yml', '.json', ''].map((extension) => `.eslintrc${extension}`),
  'package.json'
];

// Files that change the result, and are not the config.
const OTHER_SETTINGS: string[] = ['.eslintignore', 'tsconfig.json'];

// The same files as the SPFx lint task. An eslint.config.js says which
// files it is for. An .eslintrc.js does not, and SPFx's own reports errors
// in the loc/*.js files that SPFx creates.
const FLAT_PATTERNS: string[] = ['src'];
const OLD_PATTERNS: string[] = ['src/**/*.{ts,tsx}'];

const SOURCE_EXTENSIONS: string[] = ['.js', '.cjs', '.mjs', '.jsx', '.ts', '.cts', '.mts', '.tsx'];

/** Every option is described in the JSON schema, which Heft checks. */
export interface IEslintPluginOptions {
  runIn?: 'all' | 'development' | 'production' | 'none';
  failOn?: 'error' | 'warning' | 'never';
}

interface IProblems {
  errors: string[];
  warnings: string[];
}

function readJson(file: string): Record<string, unknown> {
  return JSON.parse(readFileSync(file, 'utf-8')) as Record<string, unknown>;
}

function findConfig(root: string, names: string[]): string | undefined {
  return names.find((name) => {
    const file = path.join(root, name);
    if (!statSync(file, { throwIfNoEntry: false })?.isFile()) return false;
    return name !== 'package.json' || 'eslintConfig' in readJson(file);
  });
}

/** Finds the project's own ESLint and config, or says what is missing. */
function prepare(root: string): ILintRequest {
  const { resolve } = createRequire(path.join(root, 'package.json'));
  let version: string;
  let eslint: string;
  try {
    version = String(readJson(resolve('eslint/package.json')).version);
    eslint = pathToFileURL(resolve('eslint')).href;
  } catch (error) {
    throw new Error(
      `The project's ESLint cannot be loaded. Install the project's packages, and add "eslint" to devDependencies in package.json if it is not there. (${(error as Error).message.split('\n')[0]})`
    );
  }

  // The choice that ESLint makes when it runs from the command line.
  const major = parseInt(version, 10);
  const setting = process.env.ESLINT_USE_FLAT_CONFIG;
  const flatConfig = findConfig(root, FLAT_CONFIGS);
  const oldConfig = findConfig(root, OLD_CONFIGS);
  const flat = major >= 10 || (setting !== 'false' && (major === 9 || setting === 'true' || flatConfig !== undefined));

  const config = flat ? flatConfig : oldConfig;
  if (!config) {
    const [wanted, other] = flat ? ['eslint.config.js', oldConfig] : ['.eslintrc.js', flatConfig];
    throw new Error(
      other
        ? `ESLint ${version} needs ${wanted} in the project folder, and the project has only ${other}. Convert it, or install the ESLint version that it is for.`
        : `The project has no ESLint config. Create ${wanted} in the project folder.`
    );
  }
  return { version, eslint, root, flat, config, patterns: flat ? FLAT_PATTERNS : OLD_PATTERNS };
}

/**
 * Runs ESLint in a new thread. ESLint, its plugins and the TypeScript
 * parser keep the config and the types that they have read for as long as
 * they are loaded, so in watch mode they would report on old files.
 */
async function runWorker(workerData: ILintRequest): Promise<ILintedFile[]> {
  // .js in the package. The tests run this file, and the worker, as .ts.
  const script = new URL(`./lintWorker${path.extname(import.meta.url)}`, import.meta.url);
  const worker = new Worker(script, { workerData });
  try {
    const reply = await new Promise<LintReply>((resolve, reject) => {
      worker.once('message', resolve);
      worker.once('error', reject);
      worker.once('exit', (code) => reject(new Error(`ESLint stopped without a result, with exit code ${code}.`)));
    });
    if ('failure' in reply) throw new Error(reply.failure);
    return reply.files;
  } finally {
    await worker.terminate();
  }
}

/** Sorts what ESLint found by whether it fails the build. */
function sort(files: ILintedFile[], root: string, failOn: IEslintPluginOptions['failOn']): IProblems {
  const problems: IProblems = { errors: [], warnings: [] };
  for (const { file, messages } of files) {
    const name = path.relative(root, file).replaceAll('\\', '/');
    for (const { error, line, column, text, rule } of messages) {
      const at = line === undefined ? name : `${name}:${line}:${column ?? 1}`;
      const fails = failOn === 'warning' || (failOn === 'error' && error);
      problems[fails ? 'errors' : 'warnings'].push(`${at} - ${text}${rule ? ` (${rule})` : ''}`);
    }
  }
  return problems;
}

export default class EslintPlugin implements IHeftTaskPlugin<IEslintPluginOptions> {
  public apply(
    { hooks, logger, parameters }: IHeftTaskSession,
    { buildFolderPath: root }: HeftConfiguration,
    options: IEslintPluginOptions = {}
  ): void {
    const { runIn = 'all', failOn = 'error' } = options;

    const build = parameters.production ? 'production' : 'development';
    if (runIn !== 'all' && runIn !== build) {
      // Watch mode uses this hook too when there is no runIncremental.
      let told = false;
      hooks.run.tapPromise(PLUGIN_NAME, async () => {
        if (told) return;
        told = true;
        logger.terminal.writeWarningLine(
          `Nothing lints this ${build} build: the "runIn" option is "${runIn}", and this plugin replaces the SPFx lint task.`
        );
      });
      return;
    }

    const extensions = new Set(SOURCE_EXTENSIONS);
    const check = async (): Promise<IProblems> => {
      const request = prepare(root);
      const files = await runWorker(request);
      for (const { file } of files) extensions.add(path.extname(file));
      const count = files.length === 1 ? '1 file' : `${files.length} files`;
      logger.terminal.writeLine(`ESLint ${request.version}: checked ${count} with ${request.config}`);
      return sort(files, root, failOn);
    };

    const report = ({ errors, warnings }: IProblems): void => {
      // An error fails the task. A warning does not.
      for (const message of errors) logger.emitError(new Error(message));
      for (const message of warnings) logger.emitWarning(new Error(message));
    };

    hooks.run.tapPromise(PLUGIN_NAME, async () => report(await check()));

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
      const globOptions = { cwd: root, absolute: true, dot: true };
      const sources = await watchGlobAsync('src/**/*', globOptions);
      const settings = await watchGlobAsync([...FLAT_CONFIGS, ...OLD_CONFIGS, ...OTHER_SETTINGS], globOptions);
      // The config decides which files ESLint reads, so a check can add an
      // extension. Folders below src can have an .eslintrc.js of their own.
      const inputs = (): string[] => [
        ...[...sources.keys()].filter(
          (file) => extensions.has(path.extname(file)) || path.basename(file).startsWith('.eslintrc')
        ),
        ...settings.keys()
      ];
      const isChanged = (file: string): boolean => (sources.get(file) ?? settings.get(file))!.changed;
      if (inputs().sort().join('\n') !== before || inputs().some(isChanged)) {
        // Lint every file, and not only the one that changed. A rule that
        // uses types can give another result for a file that did not change.
        last = await check();
      }
      checked = inputs().sort().join('\n');
      report(last);
    });
  }
}
