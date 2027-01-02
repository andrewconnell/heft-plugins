import { spawnSync } from 'node:child_process';
import { join } from 'node:path';

// Heft's run-script plugin runs this, so that a case of cases.json, which
// is always a Heft command, can run the setup command as a person would:
// from the bin that npm installed.

interface ScriptOptions {
  /** The plugins to add, one command each. */
  plugins: string[];
  /** The folder to run the command in, in the project. The default is the project. */
  folder?: string;
  /** Whether to build the project afterwards, to prove that the plugins run. */
  build?: boolean;
}

interface RunScriptOptions {
  heftConfiguration: { buildFolderPath: string };
  heftTaskSession: { logger: { terminal: { writeLine(text: string): void } } };
  scriptOptions: ScriptOptions;
}

export async function runAsync({ heftConfiguration, heftTaskSession, scriptOptions }: RunScriptOptions): Promise<void> {
  const project = heftConfiguration.buildFolderPath;
  const bin = (name: string): string => join(project, 'node_modules/.bin', name);
  const run = (command: string, args: string[], cwd: string): void => {
    const result = spawnSync(command, args, { cwd, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
    heftTaskSession.logger.terminal.writeLine(`${result.stdout}${result.stderr}`);
    if (result.status !== 0) throw new Error(`"${[command, ...args].join(' ')}" exited with ${result.status}`);
  };

  const cwd = join(project, scriptOptions.folder ?? '.');
  for (const plugin of scriptOptions.plugins) run(bin('heft-plugins'), ['add', plugin, '--yes'], cwd);
  // A second time, without --yes and with nobody to answer: it must find nothing to do.
  for (const plugin of scriptOptions.plugins) run(bin('heft-plugins'), ['add', plugin], cwd);
  if (scriptOptions.build) run(bin('heft'), ['build', '--clean'], project);
}
