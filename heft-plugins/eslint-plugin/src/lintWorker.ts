import { parentPort, workerData } from 'node:worker_threads';
import type { ESLint } from 'eslint';

// Runs ESLint once, in a thread of its own. EslintPlugin.ts says why.

export interface ILintRequest {
  /** The file that the project's ESLint starts from, as a URL. */
  eslint: string;
  version: string;
  /** The project folder. */
  root: string;
  /** Whether the config is an eslint.config.js, and not an .eslintrc.js. */
  flat: boolean;
  /** The config's name, for messages. */
  config: string;
  /** What to lint, relative to the project folder. */
  patterns: string[];
}

export interface ILintedFile {
  /** The full path. */
  file: string;
  messages: { error: boolean; line?: number; column?: number; text: string; rule: string | null }[];
}

export type LintReply = { files: ILintedFile[] } | { failure: string };

interface IEslintModule {
  ESLint: typeof ESLint;
  /** ESLint 8.57 and later. */
  loadESLint?: (options: { useFlatConfig: boolean }) => Promise<typeof ESLint>;
}

async function lint({ eslint, version, root, flat, config, patterns }: ILintRequest): Promise<LintReply> {
  const { default: api } = (await import(eslint)) as { default: IEslintModule };
  if (flat && !api.loadESLint) {
    return { failure: `ESLint ${version} does not read ${config}. Update ESLint to 8.57 or later.` };
  }
  const Eslint = (await api.loadESLint?.({ useFlatConfig: flat })) ?? api.ESLint;
  const linter = new Eslint({ cwd: root, errorOnUnmatchedPattern: false });
  const results = await linter.lintFiles(patterns);
  return {
    files: results.map(({ filePath, messages }) => ({
      file: filePath,
      messages: messages.map(({ severity, line, column, message, ruleId }) => ({
        error: severity === 2,
        line,
        column,
        text: message,
        rule: ruleId
      }))
    }))
  };
}

const request = workerData as ILintRequest;
try {
  parentPort!.postMessage(await lint(request));
} catch (error) {
  // Nearly always the config, or a package that it needs. When a rule
  // throws, ESLint's message names the rule and the file.
  const reason = error instanceof Error ? error.message : String(error);
  const failure = `ESLint ${request.version} could not run with ${request.config}: ${reason}`;
  parentPort!.postMessage({ failure } satisfies LintReply);
}
