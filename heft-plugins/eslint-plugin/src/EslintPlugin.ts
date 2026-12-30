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
const JS_CONFIGS: string[] = ['eslint.config.js', 'eslint.config.mjs', 'eslint.config.cjs'];
// ESLint 8 does not read these.
const TS_CONFIGS: string[] = ['eslint.config.ts', 'eslint.config.mts', 'eslint.config.cts'];
const FLAT_CONFIGS: string[] = [...JS_CONFIGS, ...TS_CONFIGS];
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

  const major = parseInt(version, 10);
  if (major < 8) throw new Error(`The project has ESLint ${version}, and this plugin needs ESLint 8 or later.`);

  // The choice that ESLint makes when it runs from the command line.
  const setting = process.env.ESLINT_USE_FLAT_CONFIG;
  const flatConfig = findConfig(root, major === 8 ? JS_CONFIGS : FLAT_CONFIGS);
  const oldConfig = findConfig(root, OLD_CONFIGS);
  const flat = major >= 10 || (setting !== 'false' && (major === 9 || setting === 'true' || flatConfig !== undefined));

  const config = flat ? flatConfig : oldConfig;
  if (!config) {
    const wanted = flat ? 'eslint.config.js' : '.eslintrc.js';
    const other = (flat ? oldConfig : flatConfig) ?? findConfig(root, TS_CONFIGS);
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
 *
 * Returns undefined when `abortSignal` stops it.
 */
async function runWorker(workerData: ILintRequest, abortSignal?: AbortSignal): Promise<ILintedFile[] | undefined> {
  if (abortSignal?.aborted) return undefined;
  const failed = (reason: string): Error =>
    new Error(`ESLint ${workerData.version} could not run with ${workerData.config}: ${reason}`);
  // .js in the package. The tests run this file, and the worker, as .ts.
  const script = new URL(`./lintWorker${path.extname(import.meta.url)}`, import.meta.url);
  const worker = new Worker(script, { workerData });
  let stop: (() => void) | undefined;
  try {
    const reply = await new Promise<LintReply | undefined>((resolve, reject) => {
      stop = () => resolve(undefined);
      abortSignal?.addEventListener('abort', stop);
      worker.once('message', resolve);
      worker.once('error', (error: NodeJS.ErrnoException) => {
        const memory = error.code === 'ERR_WORKER_OUT_OF_MEMORY';
        const advice = '. Give it more memory with the environment variable NODE_OPTIONS=--max-old-space-size=8192, in MB.';
        reject(failed(`${error.message}${memory ? advice : ''}`));
      });
      worker.once('exit', (code) => reject(failed(`it stopped without a result, with exit code ${code}.`)));
    });
    if (reply && 'failure' in reply) throw failed(reply.failure);
    return reply?.files;
  } finally {
    if (stop) abortSignal?.removeEventListener('abort', stop);
    // Also ends a rule that is still busy.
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
    { hooks, logger, parameters, taskName }: IHeftTaskSession,
    { buildFolderPath: root }: HeftConfiguration,
    options: IEslintPluginOptions = {}
  ): void {
    const { runIn = 'all', failOn = 'error' } = options;

    // Under another name, this task does not replace the SPFx lint task.
    // Heft does not tell a plugin whether config/heft.json turns that off.
    const replaces = taskName === 'lint';
    let named = replaces;
    const checkName = (): void => {
      if (named) return;
      named = true;
      logger.emitWarning(
        new Error(
          `This task is named "${taskName}", so the SPFx lint task can still run and report every problem again. Name it "lint" in config/heft.json, with "$taskPlugin.inheritanceType": "replace".`
        )
      );
    };

    const build = parameters.production ? 'production' : 'development';
    if (runIn !== 'all' && runIn !== build) {
      const skipped = replaces
        ? `Nothing lints this ${build} build: the "runIn" option is "${runIn}", and this plugin replaces the SPFx lint task.`
        : `This task does not lint this ${build} build: the "runIn" option is "${runIn}".`;
      // Watch mode uses this hook too when there is no runIncremental.
      let told = false;
      hooks.run.tapPromise(PLUGIN_NAME, async () => {
        checkName();
        if (told) return;
        told = true;
        // Heft repeats a warning in its summary. A production build is
        // often the last one before a release, so nobody should miss it.
        if (parameters.production) logger.emitWarning(new Error(skipped));
        else logger.terminal.writeWarningLine(skipped);
      });
      return;
    }

    const extensions = new Set(SOURCE_EXTENSIONS);
    /** Returns undefined when `abortSignal` stops it. */
    const check = async (abortSignal?: AbortSignal): Promise<IProblems | undefined> => {
      const request = prepare(root);
      const files = await runWorker(request, abortSignal);
      if (!files) return undefined;
      for (const { file } of files) extensions.add(path.extname(file));
      const count = files.length === 1 ? '1 file' : `${files.length} files`;
      logger.terminal.writeLine(`ESLint ${request.version}: checked ${count} with ${request.config}`);
      return sort(files, root, failOn);
    };

    const report = ({ errors, warnings }: IProblems): void => {
      checkName();
      // An error fails the task. A warning does not.
      for (const message of errors) logger.emitError(new Error(message));
      for (const message of warnings) logger.emitWarning(new Error(message));
    };

    hooks.run.tapPromise(PLUGIN_NAME, async () => {
      const problems = await check();
      if (problems) report(problems);
    });

    // Heft uses this hook in watch mode, which is how `heft start` runs.
    // It runs again when a watched file changes, and also when a task
    // before this one does, so skip the work when no file changed.
    let checked: string | undefined;
    let last: IProblems = { errors: [], warnings: [] };
    hooks.runIncremental.tapPromise(PLUGIN_NAME, async ({ watchGlobAsync, abortSignal }) => {
      // Heft says only once that a file changed. Forget the last result
      // until this run is done, so that the next run checks again if this
      // one throws, or if Heft stops it.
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
        // Heft stops a round when a file changes, and starts the next one
        // only after every task has ended.
        const problems = await check(abortSignal);
        if (!problems) return;
        last = problems;
      }
      checked = inputs().sort().join('\n');
      report(last);
    });
  }
}
