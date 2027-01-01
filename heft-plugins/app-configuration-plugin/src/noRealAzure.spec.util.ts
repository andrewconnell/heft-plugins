import { execFileSync } from 'node:child_process';
import { mkdirSync, readdirSync } from 'node:fs';
import { Socket } from 'node:net';
import * as path from 'node:path';
import { runInThisContext } from 'node:vm';

// Jest runs this before each test file (setupFiles in config/jest.config.json).
// It takes away everything that could reach the real Azure, whatever the
// plugin or Azure Identity does: the commands such as `az`, the home folder
// with its sign-ins, the AZURE_ variables, and every connection.
//
// Jest gives a test its own copy of process.env. A new process gets the real
// one, which is reached through the context that Jest itself runs in.

const empty = path.resolve('temp/empty');
mkdirSync(empty, { recursive: true });
if (readdirSync(empty).length > 0) throw new Error(`${empty} must be empty. Delete it, and run the tests again`);

const real = runInThisContext('process.env') as NodeJS.ProcessEnv;
for (const env of [real, process.env]) {
  for (const name of Object.keys(env)) {
    if (/^(AZURE|MSI|IDENTITY|IMDS|ARC|HTTPS?_PROXY|ALL_PROXY|NO_PROXY)/i.test(name)) delete env[name];
  }
  Object.assign(env, { PATH: empty, HOME: empty, USERPROFILE: empty, APPDATA: empty, LOCALAPPDATA: empty, AZURE_CONFIG_DIR: empty });
}

// Prove it with a process that gets no "env".
const script = 'JSON.stringify([process.env.PATH, process.env.HOME, process.env.AZURE_CONFIG_DIR])';
const seen = JSON.parse(execFileSync(process.execPath, ['-p', script], { encoding: 'utf8' })) as string[];
if (seen.some((value) => value !== empty)) throw new Error('A test could start a real az, so no test runs');

// fakeAzure.spec.util.ts lets its own server through, and nothing else. The
// module is the same for every test file, so keep the original only once.
const original = Symbol.for('the real connect');
const prototype = Socket.prototype as Socket & { [original]?: Socket['connect'] };
prototype[original] ??= prototype.connect;
prototype.connect = function (): Socket {
  throw new Error('No test may connect without fakeAzure.spec.util.ts');
};
