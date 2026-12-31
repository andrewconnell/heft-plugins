import { exec, execFile, type ExecFileException } from 'node:child_process';
import { existsSync } from 'node:fs';
import * as path from 'node:path';

// Signing in belongs to the CLI for Microsoft 365, which keeps tokens in its
// own store. The plugin only asks it for one, does not store it anywhere
// else, and never prints what the CLI wrote:
// its output is a token, and its errors can quote a response.

const TIMEOUT: number = 60_000;
const TOKEN: RegExp = /^[\w-]+\.[\w-]+\.[\w-]+$/;

interface IResult {
  error: ExecFileException | null;
  stdout: string;
  stderr: string;
}

/** `origin` is a checked address, so it is safe in a command line. */
function askCli(origin: string): Promise<IResult> {
  const args = ['util', 'accesstoken', 'get', '--resource', origin, '--new', '--output', 'text'];
  // Jest gives tests a copy of process.env, and this default is not that
  // copy. Pass it on, so that the tests' fake CLI is found.
  const options = { encoding: 'utf8', env: process.env, timeout: TIMEOUT, windowsHide: true } as const;
  return new Promise((resolve) => {
    const done = (error: ExecFileException | null, stdout: string, stderr: string): void => resolve({ error, stdout, stderr });
    // On Windows npm installs m365.cmd, which only a shell can start.
    const child =
      process.platform === 'win32' ? exec(['m365', ...args].join(' '), options, done) : execFile('m365', args, options, done);
    // The CLI must fail, and not wait for an answer that nobody can type.
    child.stdin?.on('error', () => {});
    child.stdin?.end();
  });
}

/** The shell on Windows gives no ENOENT, and says it in the system's language. */
function isMissingOnWindows(): boolean {
  if (process.platform !== 'win32') return false;
  const folders = (process.env.PATH ?? '').split(path.delimiter);
  return !folders.some((folder) => ['.cmd', '.exe', '.bat'].some((extension) => existsSync(path.join(folder, `m365${extension}`))));
}

/** Returns a token for the tenant at `origin`, such as https://contoso.sharepoint.com. */
export async function getToken(origin: string): Promise<string> {
  const { error, stdout, stderr } = await askCli(origin);
  if (error?.code === 'ENOENT' || (error && isMissingOnWindows())) {
    throw new Error(
      'Not signed in: there is no "m365" command. Install the CLI for Microsoft 365 ' +
        '(npm install --global @pnp/cli-microsoft365), sign in with "m365 login", and run this again.'
    );
  }
  if (error?.killed) {
    throw new Error(
      `Not signed in: "m365" gave no token in ${TIMEOUT / 1000} seconds. It may be waiting for you to sign in. ` +
        'Run "m365 login", and run this again.'
    );
  }
  if (error) {
    // Microsoft Entra's error number is safe to show, and can be looked up.
    const reason = /\bAADSTS\d+\b/.exec(`${stdout}${stderr}`)?.[0];
    throw new Error(
      `Not signed in: "m365" gave no token for ${origin}${reason ? ` (${reason})` : ''}. ` +
        'Sign in to that tenant with "m365 login", check it with "m365 status", and run this again.'
    );
  }
  const token = stdout.trim().replace(/^"(.*)"$/, '$1');
  if (!TOKEN.test(token)) {
    throw new Error(
      'Not signed in: what "m365" returned is not a token. Update the CLI for Microsoft 365, and check that ' +
        `"m365 util accesstoken get --resource ${origin} --decoded" works.`
    );
  }
  return token;
}
