import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { findAffected, lockfileSettings, readRushOutput, rushSettings, withoutDocs } from './affected.mts';

const packages = ['heft-plugins/a-plugin', 'heft-plugins/b-plugin', 'packages/shared'];
const NONE = { packages: [], template: false, site: false };

test('a change to nothing that is tested affects nothing', () => {
  const changed = ['docs/x.md', '.claude/CLAUDE.md', 'README.md', 'scripts/first-publish.mts', '.github/workflows/release.yml', ''];
  assert.deepEqual(findAffected({ changed, impacted: [], settings: false }, packages), NONE);
});

test('a plugin is affected when Rush says so, or when its test project changes', () => {
  const affected = (changed: string[], impacted: string[] = []) => findAffected({ changed, impacted, settings: false }, packages).packages;
  assert.deepEqual(affected(['heft-plugins/a-plugin/src/x.ts'], ['heft-plugins/a-plugin']), ['heft-plugins/a-plugin']);
  assert.deepEqual(affected(['test-projects/b-plugin/cases.json']), ['heft-plugins/b-plugin']);
  // Rush reads the lockfile, so the file alone says nothing
  assert.deepEqual(affected(['common/config/rush/pnpm-lock.yaml', 'rush.json'], ['heft-plugins/b-plugin']), ['heft-plugins/b-plugin']);
  assert.deepEqual(affected(['packages/shared/src/x.ts'], ['packages/shared', 'heft-plugins/a-plugin']), ['heft-plugins/a-plugin', 'packages/shared']);
});

test('undoes changes to docs for Rush, and nothing else', () => {
  const root = mkdtempSync(join(tmpdir(), 'affected-test-'));
  const git = (...args: string[]) =>
    execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', ...args], { cwd: root, encoding: 'utf8' });
  const plugin = (file: string) => join(root, 'heft-plugins/a-plugin', file);
  try {
    git('init', '-q');
    mkdirSync(plugin('src'), { recursive: true });
    for (const file of ['README.md', 'LICENSE', 'src/x.ts', 'src/fixture.md']) writeFileSync(plugin(file), 'old');
    git('add', '-A');
    git('commit', '-qm', 'old');
    const start = git('rev-parse', 'HEAD').trim();
    for (const file of ['README.md', 'RUNBOOK.md', 'src/x.ts', 'src/fixture.md']) writeFileSync(plugin(file), 'new');
    rmSync(plugin('LICENSE'));
    git('add', '-A');
    git('commit', '-qm', 'new');

    // a worktree of someone else, on a disk that is not there now
    git('worktree', 'add', '-q', '--detach', join(root, '.git/other'));
    renameSync(join(root, '.git/other'), join(root, '.git/moved'));

    const changed = git('diff', '-z', '--name-only', start, 'HEAD').split('\0');
    const left = withoutDocs(root, start, changed, (copy) =>
      execFileSync('git', ['diff-index', '--cached', '--name-only', start], { cwd: copy, encoding: 'utf8' }).trim().split('\n')
    );
    assert.deepEqual(left, ['heft-plugins/a-plugin/src/fixture.md', 'heft-plugins/a-plugin/src/x.ts']);
    assert.equal(readFileSync(plugin('README.md'), 'utf8'), 'new');
    assert.equal(git('status', '--porcelain'), '');
    assert.equal(git('worktree', 'list').trim().split('\n').length, 2);
  } finally {
    rmSync(root, { recursive: true });
  }
});

test('a plugin whose name starts like another is not affected', () => {
  const { packages: found } = findAffected({ changed: ['test-projects/a-plugin-more/cases.json'], impacted: [], settings: false }, packages);
  assert.deepEqual(found, []);
});

test('what every plugin is tested with affects every plugin and the template', () => {
  const shared = [
    'test-projects/_base/spfx-1.24/package.json', 'scripts/test-project.mts', 'scripts/pack.mts', 'scripts/plugin-rules.mts', 'scripts/affected.mts',
    'common/scripts/install-run-rush.js', 'common/config/rush/pnpm-config.json', 'common/config/rush/command-line.json',
    '.github/workflows/pull-request.yml',
  ];
  for (const file of shared) {
    const affected = findAffected({ changed: [file], impacted: [], settings: false }, packages);
    assert.deepEqual([affected.packages, affected.template], [packages, true], file);
  }
  assert.deepEqual(findAffected({ changed: ['rush.json'], impacted: [], settings: true }, packages).packages, packages);
});

test('the template is tested when it changes', () => {
  for (const file of ['templates/heft-plugin/package.json', 'scripts/new-plugin.mts']) {
    assert.deepEqual(findAffected({ changed: [file], impacted: [], settings: false }, packages), { ...NONE, template: true }, file);
  }
});

test('a new version of a dependency that every plugin has tests the template', () => {
  const template = (changed: string[], impacted: string[]) => findAffected({ changed, impacted, settings: false }, packages).template;
  const lockfile = ['common/config/rush/pnpm-lock.yaml'];
  assert.equal(template(lockfile, packages), true);
  assert.equal(template(lockfile, ['heft-plugins/a-plugin']), false);
  assert.equal(template(lockfile, []), false);
  assert.equal(template(['heft-plugins/a-plugin/src/x.ts'], packages), false);
});

test('the site is tested when it, or a file it shows, changes', () => {
  const site = (file: string) => findAffected({ changed: [file], impacted: [], settings: false }, packages).site;
  for (const file of [
    'site/src/App.tsx', 'heft-plugins/a-plugin/README.md', 'heft-plugins/a-plugin/RUNBOOK.md', 'heft-plugins/a-plugin/package.json',
    'heft-plugins/a-plugin/heft-plugin.json', 'heft-plugins/a-plugin/src/schemas/x.schema.json', '.release-please-manifest.json',
    'packages/shared/README.md', 'packages/shared/RUNBOOK.md', 'packages/shared/package.json',
    'scripts/plugin-rules.mts', 'scripts/test-project.mts', 'scripts/pack.mts', '.github/workflows/pull-request.yml',
  ]) {
    assert.ok(site(file), file);
  }
  for (const file of ['heft-plugins/a-plugin/src/x.ts', 'packages/shared/src/x.ts', 'heft-plugins/a-plugin/CHANGELOG.md', 'docs/site.md', 'common/config/rush/pnpm-lock.yaml']) {
    assert.ok(!site(file), file);
  }
});

test("compares rush.json without its list of projects", () => {
  const rush = (pnpm: string, project: string) => `/* a */\n{\n  // b\n  "pnpmVersion": "${pnpm}",\n  "projects": [{ "packageName": "${project}" }]\n}`;
  assert.equal(rushSettings(rush('10', 'a')), rushSettings(rush('10', 'b')));
  assert.notEqual(rushSettings(rush('10', 'a')), rushSettings(rush('11', 'a')));
});

test('compares the lockfile without its packages', () => {
  const lock = (links: boolean, version: string) => `lockfileVersion: '9.0'\n\nsettings:\n  excludeLinksFromLockfile: ${links}\n\nimporters:\n\n  a: ${version}\n`;
  assert.equal(lockfileSettings(lock(false, '1')), lockfileSettings(lock(false, '2')));
  assert.notEqual(lockfileSettings(lock(false, '1')), lockfileSettings(lock(true, '1')));
  assert.throws(() => lockfileSettings('{}'), /importers/);
});

test("reads the projects from Rush's output, and fails without them", () => {
  const output = 'Installing {x}\n\n{\n  "projects": [\n    { "path": "heft-plugins/a-plugin" }\n  ]\n}\n';
  assert.deepEqual(readRushOutput(output), ['heft-plugins/a-plugin']);
  assert.throws(() => readRushOutput('Rush failed'), /Rush/);
});
