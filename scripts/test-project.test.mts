import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { publishedPackages } from './plugin-rules.mts';
import { findFolder, checkResult, checkTestProject, isStale, readCases, readInstall, resetProject, spfxVersions } from './test-project.mts';

function withFiles<T>(files: Record<string, string>, use: (root: string) => T): T {
  const root = mkdtempSync(join(tmpdir(), 'test-project-'));
  try {
    for (const [path, text] of Object.entries(files)) {
      mkdirSync(dirname(join(root, path)), { recursive: true });
      writeFileSync(join(root, path), text);
    }
    return use(root);
  } finally {
    rmSync(root, { recursive: true });
  }
}

const pass = { name: 'works', command: ['build'], expect: { build: 'passes', output: ['checked'] } };
const fail = { name: 'breaks', command: ['build'], expect: { build: 'fails', output: ['bad thing'] } };
const read = (cases: unknown) =>
  withFiles({ 'cases.json': JSON.stringify({ cases }) }, (root) => readCases(root));

test('reads a pass case and a fail case', () => {
  assert.equal(read([pass, fail]).length, 2);
});

test('needs a case that passes and a case that fails', () => {
  assert.throws(() => read([pass]), /case that fails/);
  assert.throws(() => read([fail]), /case that passes/);
});

test('a fail case must name the message, so that any other failure does not count', () => {
  assert.throws(() => read([pass, { ...fail, expect: { build: 'fails' } }]), /breaks.*output/);
});

test('a pass case must name what the plugin did, so that a plugin that never ran does not count', () => {
  assert.throws(() => read([{ ...pass, expect: { build: 'passes' } }, fail]), /works.*output.*files/);
  assert.throws(() => read([{ ...pass, expect: { build: 'passes', noOutput: ['x'] } }, fail]), /works/);
  assert.equal(read([{ ...pass, expect: { build: 'passes', files: ['temp/a.json'] } }, fail]).length, 2);
});

test('rejects a field of the wrong type', () => {
  assert.throws(() => read([{ ...pass, command: undefined }, fail]), /command/);
  assert.throws(() => read([{ ...pass, command: 'build' }, fail]), /command/);
  assert.throws(() => read([{ ...pass, expect: { build: 'passes', output: 'zebra' } }, fail]), /output/);
  assert.throws(() => read([{ ...pass, expect: { build: 'passes', output: [''] } }, fail]), /output/);
});

test('rejects a package.json that npm would never install', () => {
  const cases = JSON.stringify({ cases: [pass, fail] });
  withFiles({ 'cases.json': cases, 'project/package.json': '{}' }, (dir) => {
    assert.throws(() => readCases(dir), /project\/package\.json/);
  });
});

test('reads the packages to install for one SPFx version', () => {
  const readFor = (install: unknown, spfx: string) =>
    withFiles({ 'cases.json': JSON.stringify({ install, cases: [pass, fail] }) }, (dir) => readInstall(dir, spfx));
  assert.deepEqual(readFor(undefined, '1.24'), []);
  const install = { '1.22': ['a@1'], '1.24': ['a@2', 'b'] };
  assert.deepEqual(readFor(install, '1.22'), ['a@1']);
  assert.deepEqual(readFor(install, '1.24'), ['a@2', 'b']);
  assert.throws(() => readFor(install, '1.25'), /install.*1\.25/);
  for (const wrong of [null, ['a'], { '1.24': 'a' }, { '1.24': [''] }]) {
    assert.throws(() => readFor(wrong, '1.24'), /install/);
  }
});

test('every case starts from a clean project', () => {
  const files = {
    'base/package.json': 'base',
    'base/src/a.ts': 'base',
    'installed/package.json': 'installed',
    'installed/package-lock.json': 'lock',
    'project/node_modules/x/index.js': 'x',
    'project/package.json': 'from the last case',
    'project/package-lock.json': 'from the last case',
    'project/lib/old.js': 'old',
    'project/src/a.ts': 'from the last case',
    'test/project/config/heft.json': 'all cases',
    'test/one/package.json': 'one',
  };
  withFiles(files, (root) => {
    const at = (path: string) => join(root, path);
    const text = (path: string) => readFileSync(at(`project/${path}`), 'utf8');
    resetProject(at('project'), at('base'), at('installed'), [at('test/project')]);
    assert.equal(text('package.json'), 'installed');
    assert.equal(text('package-lock.json'), 'lock');
    assert.equal(text('src/a.ts'), 'base');
    assert.equal(text('config/heft.json'), 'all cases');
    assert.equal(text('node_modules/x/index.js'), 'x');
    assert.ok(!existsSync(at('project/lib')));

    resetProject(at('project'), at('base'), at('installed'), [at('test/project'), at('test/one')]);
    assert.equal(text('package.json'), 'one');
  });
});

test('notices a source file that is newer than the build', () => {
  withFiles({ 'src/a.ts': '', 'src/a.spec.ts': '', 'lib/a.js': '' }, (dir) => {
    const set = (path: string, seconds: number) => utimesSync(join(dir, path), seconds, seconds);
    set('lib/a.js', 100);
    set('src/a.ts', 50);
    set('src/a.spec.ts', 200);
    assert.equal(isStale(dir), false);
    set('src/a.ts', 150);
    assert.equal(isStale(dir), true);
  });
});

test('rejects a misspelled field and a missing folder', () => {
  assert.throws(() => read([{ ...pass, comand: [] }, fail]), /comand/);
  assert.throws(() => read([{ ...pass, expect: { build: 'passes', ouput: [] } }, fail]), /ouput/);
  assert.throws(() => read([{ ...pass, files: 'nope' }, fail]), /nope/);
});

const run = (expect: object, result: object, files: Record<string, string> = {}) =>
  withFiles({ 'keep.txt': '', ...files }, (project) =>
    checkResult(
      { name: 'x', command: ['build'], expect: { build: 'passes', ...expect } } as Parameters<typeof checkResult>[0],
      { status: 0, output: '', ...result },
      project
    )
  );

test('checks the exit code', () => {
  assert.deepEqual(run({}, {}), []);
  assert.match(run({}, { status: 1 })[0]!, /should pass.*1/);
  assert.match(run({ build: 'fails' }, {})[0]!, /should fail/);
  assert.deepEqual(run({ build: 'fails' }, { status: 1 }), []);
});

test('a build that was killed is a problem even when it should fail', () => {
  assert.match(run({ build: 'fails' }, { status: null })[0]!, /did not finish/);
});

test('checks messages, without colors', () => {
  assert.deepEqual(run({ output: ['a\\.scss:1'] }, { output: 'src/\u001b[33ma.scss\u001b[39m:1' }), []);
  assert.match(run({ output: ['nope'] }, { output: 'yes' })[0]!, /nope/);
  assert.match(run({ noOutput: ['secret'] }, { output: 'a secret' })[0]!, /secret/);
});

test('checks files', () => {
  assert.deepEqual(run({ files: ['temp/a.json'] }, {}, { 'temp/a.json': '' }), []);
  assert.match(run({ files: ['temp/a.json'] }, {})[0]!, /temp\/a\.json/);
  assert.match(run({ noFiles: ['temp/a.json'] }, {}, { 'temp/a.json': '' })[0]!, /temp\/a\.json/);
});

test('checks what is in a file', () => {
  const files = { 'temp/a.json': '{\n  "a": 1\n}' };
  assert.deepEqual(run({ contents: { 'temp/a.json': ['^  "a": 1$'] }, noContents: { 'temp/a.json': ['b'] } }, {}, files), []);
  assert.match(run({ contents: { 'temp/a.json': ['b'] } }, {}, files)[0]!, /temp\/a\.json should match \/b\//);
  assert.match(run({ noContents: { 'temp/a.json': ['a'] } }, {}, files)[0]!, /should not match \/a\//);
  // a file that is not there proves nothing
  assert.match(run({ noContents: { 'temp/b.json': ['a'] } }, {}, files)[0]!, /should write temp\/b\.json/);

  const contents = { 'temp/a.json': ['a'] };
  assert.equal(read([{ ...pass, expect: { build: 'passes', contents } }, fail]).length, 2);
  assert.throws(() => read([{ ...pass, expect: { build: 'passes', noContents: contents } }, fail]), /works/);
  assert.throws(() => read([{ ...pass, expect: { build: 'passes', contents: { 'temp/a.json': 'a' } } }, fail]), /contents/);
});

test('finds a package by its folder name, and refuses a name that is not one', () => {
  const folders = ['heft-plugins/a-plugin', 'packages/b'];
  assert.equal(findFolder(folders, 'a-plugin'), 'heft-plugins/a-plugin');
  assert.equal(findFolder(folders, 'b'), 'packages/b');
  assert.throws(() => findFolder(folders, 'a'), /no package "a".*a-plugin, b/);
});

test('every package has a test project with a pass case and a fail case', () => {
  const root = join(import.meta.dirname, '..');
  const folders = publishedPackages(root);
  assert.deepEqual(folders.flatMap((folder) => checkTestProject(root, folder)), []);
});

test('checks the packages to install for every SPFx version', () => {
  const check = (extra: object) =>
    withFiles(
      {
        'test-projects/_base/spfx-1.22/package.json': '{}',
        'test-projects/_base/spfx-1.24/package.json': '{}',
        'test-projects/a-plugin/cases.json': JSON.stringify({ ...extra, cases: [pass, fail] }),
      },
      (root) => checkTestProject(root, 'heft-plugins/a-plugin')
    );
  assert.deepEqual(check({}), []);
  assert.deepEqual(check({ install: { '1.22': ['a@1'], '1.24': ['a@2'] } }), []);
  assert.match(check({ install: { '1.24': ['a@2'] } })[0]!, /cases\.json: install.*1\.22/);
  assert.match(check({ install: { '1.22': ['a@1'] } })[0]!, /cases\.json: install.*1\.24/);
  assert.match(check({ instal: { '1.24': ['a@2'] } })[0]!, /unknown field: instal$/);
});

test('finds the SPFx versions that have a base project', () => {
  assert.deepEqual(spfxVersions(join(import.meta.dirname, '..')).sort(), ['1.22', '1.24']);
});

test('reports a plugin with no test project', () => {
  withFiles({ 'heft-plugins/a-plugin/package.json': '{}' }, (root) => {
    assert.match(checkTestProject(root, 'heft-plugins/a-plugin')[0]!, /test-projects\/a-plugin\/cases\.json/);
  });
});
