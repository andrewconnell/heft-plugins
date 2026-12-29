import { readFile } from 'node:fs/promises';
import * as path from 'node:path';
import type { HeftConfiguration, IHeftTaskPlugin, IHeftTaskSession } from '@rushstack/heft';

export const PLUGIN_NAME: string = '{{name}}-plugin';

const DEFAULT_FILES: string[] = ['src/**/*.ts', 'src/**/*.tsx'];

/** Every option is described in the JSON schema, which Heft checks. */
export interface I{{Name}}PluginOptions {
  files?: string[];
  forbidden?: string;
}

/** Returns one message for each line that holds the forbidden text. */
async function check(files: string[], forbidden: string, root: string): Promise<string[]> {
  const problems: string[] = [];
  for (const file of files.sort()) {
    const lines = (await readFile(file, 'utf-8')).split('\n');
    lines.forEach((line, index) => {
      if (line.includes(forbidden)) {
        const name = path.relative(root, file).replaceAll('\\', '/');
        problems.push(`${name}:${index + 1} - remove "${forbidden}"`);
      }
    });
  }
  return problems;
}

export default class {{Name}}Plugin implements IHeftTaskPlugin<I{{Name}}PluginOptions> {
  public apply(
    { hooks, logger }: IHeftTaskSession,
    { buildFolderPath }: HeftConfiguration,
    options: I{{Name}}PluginOptions = {}
  ): void {
    const { files = DEFAULT_FILES, forbidden } = options;
    const globOptions = { cwd: buildFolderPath, absolute: true };

    const report = (problems: string[]): void => {
      // An error fails the task. Each one says where, and what to do.
      for (const problem of problems) logger.emitError(new Error(problem));
    };

    if (!forbidden) {
      // Watch mode uses this hook too when there is no runIncremental.
      let told = false;
      hooks.run.tapPromise(PLUGIN_NAME, async () => {
        if (!told) logger.terminal.writeLine('Nothing to check. Set the "forbidden" option in config/heft.json.');
        told = true;
      });
      return;
    }

    hooks.run.tapPromise(PLUGIN_NAME, async ({ globAsync }) => {
      const found = await globAsync(files, globOptions);
      logger.terminal.writeLine(`Checking ${found.length} files`);
      report(await check(found, forbidden, buildFolderPath));
    });

    // Heft uses this hook in watch mode, which is how `heft start` runs.
    // It runs again when a watched file changes, and also when a task
    // before this one does, so skip the work when no file changed.
    let checked: string | undefined;
    let last: string[] = [];
    hooks.runIncremental.tapPromise(PLUGIN_NAME, async ({ watchGlobAsync }) => {
      try {
        const states = await watchGlobAsync(files, globOptions);
        const found = [...states.keys()].sort();
        const list = found.join('\n');
        if (list !== checked || [...states.values()].some((state) => state.changed)) {
          // Forget the last result first, so that a run that fails is not
          // followed by one that passes.
          checked = undefined;
          last = await check(found, forbidden, buildFolderPath);
          checked = list;
        }
        report(last);
      } catch (error) {
        // Never throw here. Heft would stop watching this plugin's files.
        logger.emitError(error instanceof Error ? error : new Error(String(error)));
      }
    });
  }
}
