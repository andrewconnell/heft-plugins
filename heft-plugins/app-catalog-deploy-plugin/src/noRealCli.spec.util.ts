import { execFileSync } from 'node:child_process';
import { mkdirSync, readdirSync } from 'node:fs';
import * as path from 'node:path';
import { runInThisContext } from 'node:vm';

// Jest runs this before each test file (setupFiles in config/jest.config.json).
// It takes PATH and the home folder away from the real process, so that no
// test can start a real m365 or find its sign-in, whatever the plugin does.
//
// Jest gives a test its own copy of process.env. A new process gets the real
// one, which is reached through the context that Jest itself runs in.

const empty = path.resolve('temp/empty');
mkdirSync(empty, { recursive: true });
if (readdirSync(empty).length > 0) throw new Error(`${empty} must be empty. Delete it, and run the tests again`);

const real = runInThisContext('process.env') as NodeJS.ProcessEnv;
for (const env of [real, process.env]) Object.assign(env, { PATH: empty, HOME: empty, USERPROFILE: empty });

// Prove it with a process that gets no "env".
const script = 'JSON.stringify([process.env.PATH, process.env.HOME, process.env.USERPROFILE])';
const seen = JSON.parse(execFileSync(process.execPath, ['-p', script], { encoding: 'utf8' })) as string[];
if (seen.some((value) => value !== empty)) throw new Error('A test could start a real m365, so no test runs');
