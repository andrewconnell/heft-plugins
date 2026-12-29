import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { isTrusted, makeCandidate, releasedTags, waitUntil } from './first-publish.mts';
import { releaseFromTag, releasesFromOutputs } from './released.mts';

const config = {
  'heft-plugins/a-plugin': { component: 'heft-a-plugin' },
  'packages/b-v2': { component: 'b-v2' },
};
const release = {
  folder: 'heft-plugins/a-plugin',
  name: '@andrewconnell/heft-a-plugin',
  version: '0.1.0',
  tag: 'heft-a-plugin-v0.1.0',
};

test('reads a release from its tag', () => {
  assert.deepEqual(releaseFromTag('heft-a-plugin-v0.1.0', config), release);
  assert.equal(releaseFromTag('b-v2-v1.0.0', config).folder, 'packages/b-v2');
});

test('rejects a tag that is not a release of this repo', () => {
  for (const tag of ['', 'v1.0.0', 'heft-c-plugin-v0.1.0', 'heft-a-plugin', 'heft-a-plugin-v0.1.0; ls']) {
    assert.throws(() => releaseFromTag(tag, config), /is not the tag/, tag);
  }
});

test("reads release-please's outputs", () => {
  const outputs = {
    paths_released: '["heft-plugins/a-plugin"]',
    'heft-plugins/a-plugin--tag_name': 'heft-a-plugin-v0.1.0',
  };
  assert.deepEqual(releasesFromOutputs(outputs, config), [release]);
  assert.deepEqual(releasesFromOutputs({ paths_released: '[]' }, config), []);
  assert.deepEqual(releasesFromOutputs({}, config), []);
});

test('a package is released once its version is past 0.0.0', () => {
  assert.deepEqual(releasedTags({ 'heft-plugins/a-plugin': '0.0.0', 'packages/b-v2': '0.1.0' }, config), ['b-v2-v0.1.0']);
});

test('takes a packed file only from the release workflow on main', () => {
  const from = { id: 1, head_branch: 'main', head_repository_id: 7, repository_id: 7 };
  const run = { path: '.github/workflows/release.yml', event: 'push' };
  assert.equal(isTrusted({ expired: false, workflow_run: from }, run), true);
  assert.equal(isTrusted({ expired: false, workflow_run: from }, { ...run, event: 'workflow_dispatch' }), true);

  assert.equal(isTrusted({ expired: true, workflow_run: from }, run), false);
  assert.equal(isTrusted({ expired: false, workflow_run: { ...from, head_branch: 'x' } }, run), false);
  assert.equal(isTrusted({ expired: false, workflow_run: { ...from, head_repository_id: 8 } }, run), false);
  assert.equal(isTrusted({ expired: false, workflow_run: from }, { ...run, event: 'pull_request' }), false);
  assert.equal(isTrusted({ expired: false, workflow_run: from }, { ...run, path: '.github/workflows/pull-request.yml' }), false);
});

test('makes a release candidate, and only from the right package', () => {
  const dir = mkdtempSync(join(tmpdir(), 'candidate-'));
  const path = join(dir, 'package.json');
  try {
    writeFileSync(path, JSON.stringify({ name: release.name, version: '0.1.0', main: 'x' }));
    assert.equal(makeCandidate(dir, release), '0.1.0-rc.0');
    assert.deepEqual(JSON.parse(readFileSync(path, 'utf8')), { name: release.name, version: '0.1.0-rc.0', main: 'x' });
    assert.throws(() => makeCandidate(dir, release), /and the release is/);
  } finally {
    rmSync(dir, { recursive: true });
  }
});

test('waits until npm shows a package, also when npm fails in between', async () => {
  const answers = [false, new Error('npm answered 503'), true];
  const check = async (): Promise<boolean> => {
    const answer = answers.shift();
    if (answer instanceof Error) throw answer;
    return answer ?? false;
  };
  assert.equal(await waitUntil(check, 1000, 1), true);
  assert.deepEqual(answers, []);
});

test('stops waiting for a package that npm never shows', async () => {
  assert.equal(await waitUntil(async () => false, 20, 1), false);
});
