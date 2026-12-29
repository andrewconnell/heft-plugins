import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { closeSync, cpSync, mkdirSync, mkdtempSync, openSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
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

test('waits until a check is true', async () => {
  const answers = [false, false, true];
  assert.equal(await waitUntil(async () => answers.shift() ?? false, 1000, 1), true);
  assert.deepEqual(answers, []);
});

test('stops waiting when time runs out', async () => {
  assert.equal(await waitUntil(async () => false, 20, 1), false);
});

/** Runs the script with a fake npm, gh and registry. Nothing leaves the machine. */
function firstPublish(failing = ''): { status: number | null; output: string; calls: string[]; errorsBeforeWait: string } {
  const root = mkdtempSync(join(tmpdir(), 'first-publish-test-'));
  try {
    const bin = join(root, 'bin');
    const log = join(root, 'calls');
    mkdirSync(bin);
    mkdirSync(join(root, 'scripts'));
    for (const file of ['first-publish.mts', 'released.mts']) cpSync(join(import.meta.dirname, file), join(root, 'scripts', file));
    writeFileSync(log, '');
    const names = ['a', 'b'];
    writeFileSync(
      join(root, 'release-please-config.json'),
      JSON.stringify({ packages: Object.fromEntries(names.map((n) => [`heft-plugins/${n}-plugin`, { component: `heft-${n}-plugin` }])) })
    );
    writeFileSync(join(root, '.release-please-manifest.json'), JSON.stringify(Object.fromEntries(names.map((n) => [`heft-plugins/${n}-plugin`, '0.1.0']))));

    const fake = (name: string, code: string): void => writeFileSync(join(bin, name), `#!${process.execPath}\n${code}`, { mode: 0o755 });
    fake('npm', `
      const args = process.argv.slice(2);
      if (args[0] === '--version') { console.log('11.21.3'); process.exit(); }
      const target = args[0] === 'trust' ? args[2] : JSON.parse(require('fs').readFileSync(args[1] + '/package.json', 'utf8')).name;
      require('fs').appendFileSync(${JSON.stringify(log)}, args[0] + ' ' + target + '\\n');
      process.exit(args[0] + ' ' + target === ${JSON.stringify(failing)} ? 1 : 0);`);
    fake('gh', `
      const fs = require('fs'), args = process.argv.slice(2);
      if (args[0] === 'run') {
        const dir = args[args.indexOf('--dir') + 1], tag = args[args.indexOf('--name') + 1];
        fs.mkdirSync(dir + '/package');
        fs.writeFileSync(dir + '/package/package.json', JSON.stringify({ name: '@andrewconnell/' + tag.replace('-v0.1.0', ''), version: '0.1.0' }));
        require('child_process').execFileSync('tar', ['-czf', dir + '/p.tgz', '-C', dir, 'package']);
      } else if (args[1].includes('artifacts')) {
        console.log(JSON.stringify({ artifacts: [{ expired: false, workflow_run: { id: 1, head_branch: 'main', head_repository_id: 1, repository_id: 1 } }] }));
      } else console.log(JSON.stringify({ path: '.github/workflows/release.yml', event: 'push' }));`);
    // npm has no package until its publish worked
    const preload = join(root, 'fetch.mjs');
    writeFileSync(preload, `
      import { readFileSync } from 'node:fs';
      globalThis.fetch = async (url) => {
        const name = decodeURIComponent(String(url).split('.org/')[1]);
        const shown = readFileSync(${JSON.stringify(log)}, 'utf8').includes('publish ' + name);
        return { status: shown ? 200 : 404 };
      };`);
    const env = { ...process.env, PATH: `${bin}:${process.env.PATH}`, TMPDIR: root };
    // never go on with the real npm
    assert.equal(spawnSync('npm', ['--version'], { encoding: 'utf8', env }).stdout.trim(), '11.21.3');
    // one stream, so that the order is the order on a terminal
    const both = join(root, 'output');
    const fd = openSync(both, 'w');
    const result = spawnSync(process.execPath, ['--import', preload, join(root, 'scripts/first-publish.mts'), '--yes'], {
      stdio: ['ignore', fd, fd],
      env,
      timeout: 20_000,
    });
    closeSync(fd);
    const output = readFileSync(both, 'utf8');
    return { status: result.status, output, errorsBeforeWait: output.split('Waiting until')[0] ?? '', calls: readFileSync(log, 'utf8').trim().split('\n') };
  } finally {
    rmSync(root, { recursive: true });
  }
}

test('publishes each package, waits, and then says what to do', () => {
  const { status, output, calls } = firstPublish();
  assert.equal(status, 0, output);
  assert.deepEqual(calls, ['a', 'b'].flatMap((n) => [`publish @andrewconnell/heft-${n}-plugin`, `trust @andrewconnell/heft-${n}-plugin`]));
  assert.match(output, /npm shows @andrewconnell\/heft-a-plugin[\s\S]*Now, run the failed publish jobs/);
});

test('goes on after a package without a trusted publisher', () => {
  const { status, output, calls, errorsBeforeWait } = firstPublish('trust @andrewconnell/heft-a-plugin');
  assert.equal(status, 1);
  assert.ok(calls.includes('trust @andrewconnell/heft-b-plugin'));
  assert.match(output, /npm shows @andrewconnell\/heft-a-plugin/);
  assert.match(output, /heft-a-plugin has no trusted publisher[\s\S]*npm trust github @andrewconnell\/heft-a-plugin/);
  assert.match(output, /After that, run the failed publish jobs/);
  // someone may stop the script while it waits
  assert.ok(errorsBeforeWait.includes('npm trust github @andrewconnell/heft-a-plugin'));
});

test('goes on after a package that npm refuses', () => {
  const { status, output, calls } = firstPublish('publish @andrewconnell/heft-a-plugin');
  assert.equal(status, 1);
  assert.ok(!calls.includes('trust @andrewconnell/heft-a-plugin'));
  assert.ok(calls.includes('trust @andrewconnell/heft-b-plugin'));
  assert.match(output, /heft-a-plugin is not published[\s\S]*run this script again/);
});
