import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { checkSharedCode, copySharedCode, OWN_VERSIONS, SHARED_CODE } from './shared-code.mts';

const SHARED = { 'src/a.ts': ['one', 'two', 'three'], 'src/b.ts': ['two', 'three'] };

function withPlugins(files: Record<string, string>, use: (root: string) => void): void {
  const root = mkdtempSync(join(tmpdir(), 'shared-code-'));
  try {
    for (const plugin of ['one', 'two', 'three']) mkdirSync(join(root, 'heft-plugins', plugin, 'src'), { recursive: true });
    for (const [file, text] of Object.entries(files)) writeFileSync(join(root, 'heft-plugins', file), text);
    use(root);
  } finally {
    rmSync(root, { recursive: true });
  }
}

const SAME = { 'one/src/a.ts': 'a', 'two/src/a.ts': 'a', 'three/src/a.ts': 'a', 'two/src/b.ts': 'b', 'three/src/b.ts': 'b' };

test('the shared files of this repo are the same', () => {
  assert.deepEqual(checkSharedCode(join(import.meta.dirname, '..'), SHARED_CODE, OWN_VERSIONS), []);
});

test('copies that are the same pass', () => {
  withPlugins(SAME, (root) => assert.deepEqual(checkSharedCode(root, SHARED, {}), []));
});

test('a copy that differs or is missing is named', () => {
  withPlugins({ ...SAME, 'three/src/a.ts': 'changed' }, (root) => {
    rmSync(join(root, 'heft-plugins/three/src/b.ts'));
    const problems = checkSharedCode(root, SHARED, {});
    assert.equal(problems.length, 2);
    assert.match(problems[0]!, /^src\/a\.ts is not the same in one and three/);
    assert.match(problems[1]!, /^src\/b\.ts is not the same in two and three/);
  });
});

test('a missing first copy is named', () => {
  withPlugins(SAME, (root) => {
    rmSync(join(root, 'heft-plugins/one/src/a.ts'));
    assert.match(checkSharedCode(root, SHARED, {})[0]!, /one\/src\/a\.ts is missing/);
  });
});

test('a plugin that has a shared file and is in no list is named, with what to add', () => {
  withPlugins({ ...SAME, 'one/src/b.ts': 'b' }, (root) => {
    const problems = checkSharedCode(root, SHARED, {});
    assert.equal(problems.length, 1);
    assert.match(problems[0]!, /^heft-plugins\/one\/src\/b\.ts has the name of a shared file, and scripts\/shared-code\.mts does not list it/);
    assert.match(problems[0]!, /add 'one' to 'src\/b\.ts' in SHARED_CODE/);
    assert.match(problems[0]!, /add 'one': '<reason>' to 'src\/b\.ts' in OWN_VERSIONS/);
  });
});

test('a plugin with its own version and a reason passes', () => {
  withPlugins({ ...SAME, 'one/src/b.ts': 'other' }, (root) => {
    assert.deepEqual(checkSharedCode(root, SHARED, { 'src/b.ts': { one: 'another service' } }), []);
  });
});

test('an own version without a file or a reason, or that is also shared, is named', () => {
  withPlugins(SAME, (root) => {
    assert.match(checkSharedCode(root, SHARED, { 'src/b.ts': { one: 'gone' } })[0]!, /one\/src\/b\.ts does not exist/);
    assert.match(checkSharedCode(root, SHARED, { 'src/b.ts': { two: 'both' } })[0]!, /two is in SHARED_CODE and in OWN_VERSIONS/);
  });
  withPlugins({ ...SAME, 'one/src/b.ts': 'other' }, (root) => {
    assert.match(checkSharedCode(root, SHARED, { 'src/b.ts': { one: ' ' } })[0]!, /needs a reason/);
  });
});

test('copying takes the files of the named plugin, and only those that differ', () => {
  withPlugins({ ...SAME, 'two/src/a.ts': 'new' }, (root) => {
    assert.deepEqual(copySharedCode(root, SHARED, 'two'), ['heft-plugins/one/src/a.ts', 'heft-plugins/three/src/a.ts']);
    assert.equal(readFileSync(join(root, 'heft-plugins/one/src/a.ts'), 'utf8'), 'new');
    assert.deepEqual(checkSharedCode(root, SHARED, {}), []);
  });
});

test('copying from a plugin that shares nothing fails', () => {
  withPlugins(SAME, (root) => assert.throws(() => copySharedCode(root, SHARED, 'four'), /not a plugin that shares code/));
});
