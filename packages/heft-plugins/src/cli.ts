#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { createInterface } from 'node:readline/promises';
import { run } from './run.js';

async function confirm(question: string): Promise<boolean> {
  const readline = createInterface({ input: process.stdin, output: process.stdout });
  try {
    return /^y(es)?$/i.test((await readline.question(question)).trim());
  } catch {
    // Ctrl+C or Ctrl+D at the question is a no.
    console.log('');
    return false;
  } finally {
    readline.close();
  }
}

/** The names come from this package's own list, never from the command line. */
function install(packages: string[], cwd: string): number {
  // On Windows npm is a script, which only a shell can start.
  const result = spawnSync('npm', ['install', '--save-dev', ...packages], { cwd, stdio: 'inherit', shell: process.platform === 'win32' });
  if (result.error) console.error(`npm did not start: ${result.error.message}`);
  return result.status ?? 1;
}

process.exitCode = await run(process.argv.slice(2), {
  cwd: process.cwd(),
  log: (text) => console.log(text),
  error: (text) => console.error(text),
  confirm: process.stdin.isTTY ? confirm : undefined,
  install,
});
