import { test } from 'node:test';
import assert from 'node:assert/strict';
import { waitForNpm } from './wait-for-npm.mts';

const a = { name: '@andrewconnell/heft-a-plugin', version: '0.10.0' };
const b = { name: '@andrewconnell/heft-b-plugin', version: '1.0.0' };

/** Gives each package's answers in turn, and then repeats the last one. */
function npm(answers: Record<string, (string | Error)[]>): (name: string) => Promise<string> {
  return async (name) => {
    const left = answers[name]!;
    const answer = left.length > 1 ? left.shift()! : left[0]!;
    if (answer instanceof Error) throw answer;
    return answer;
  };
}

test('waits while latest is an older version or the release candidate', async () => {
  const answers = { [a.name]: ['0.9.0', '0.10.0-rc.0', '0.10.0'] };
  assert.deepEqual(await waitForNpm([a], npm(answers), 1000, 1), []);
  assert.deepEqual(answers[a.name], ['0.10.0']);
});

test('tries again when npm does not answer', async () => {
  assert.deepEqual(await waitForNpm([a], npm({ [a.name]: [new Error('npm answered 503'), '0.10.0'] }), 1000, 1), []);
});

test('does not wait for a version that a newer one replaced', async () => {
  assert.deepEqual(await waitForNpm([a], npm({ [a.name]: ['0.11.0'] }), 20, 1), []);
});

test('names only the packages that npm does not show in time, and why', async () => {
  const answers = { [a.name]: ['0.10.0-rc.0'], [b.name]: ['1.0.0'] };
  assert.deepEqual(await waitForNpm([a, b], npm(answers), 20, 1), [`${a.name}@0.10.0: latest is 0.10.0-rc.0`]);
  const down = { [a.name]: [new Error('npm answered 503')] };
  assert.deepEqual(await waitForNpm([a], npm(down), 20, 1), [`${a.name}@0.10.0: npm answered 503`]);
});
