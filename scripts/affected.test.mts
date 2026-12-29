import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findAffected, readRushOutput, settings } from './affected.mts';

const packages = ['heft-plugins/a-plugin', 'heft-plugins/b-plugin', 'packages/shared'];
const NONE = { packages: [], template: false, site: false };

test('a change to nothing that is tested affects nothing', () => {
  const changed = ['docs/x.md', '.claude/CLAUDE.md', 'README.md', 'scripts/first-publish.mts', '.github/workflows/release.yml', ''];
  assert.deepEqual(findAffected({ changed, impacted: [], rushSettings: false }, packages), NONE);
});

test('a plugin is affected when Rush says so, or when its test project changes', () => {
  const affected = (changed: string[], impacted: string[] = []) => findAffected({ changed, impacted, rushSettings: false }, packages).packages;
  assert.deepEqual(affected(['heft-plugins/a-plugin/src/x.ts'], ['heft-plugins/a-plugin']), ['heft-plugins/a-plugin']);
  assert.deepEqual(affected(['test-projects/b-plugin/cases.json']), ['heft-plugins/b-plugin']);
  // Rush reads the lockfile, so the file alone says nothing
  assert.deepEqual(affected(['common/config/rush/pnpm-lock.yaml', 'rush.json'], ['heft-plugins/b-plugin']), ['heft-plugins/b-plugin']);
  assert.deepEqual(affected(['packages/shared/src/x.ts'], ['packages/shared', 'heft-plugins/a-plugin']), ['heft-plugins/a-plugin', 'packages/shared']);
});

test('docs of a plugin do not run its tests', () => {
  const impacted = ['heft-plugins/a-plugin'];
  const affected = (...changed: string[]) => findAffected({ changed, impacted, rushSettings: false }, packages).packages;
  assert.deepEqual(affected('heft-plugins/a-plugin/README.md', 'heft-plugins/a-plugin/CHANGELOG.md', 'heft-plugins/a-plugin/LICENSE', 'docs/x.md'), []);
  assert.deepEqual(affected('heft-plugins/a-plugin/README.md', 'heft-plugins/a-plugin/src/x.ts'), impacted);
  assert.deepEqual(affected('heft-plugins/a-plugin/src/fixtures/x.md'), impacted);
  // here the docs may not be the reason that Rush names the plugin
  assert.deepEqual(affected('heft-plugins/a-plugin/README.md', 'common/config/rush/pnpm-lock.yaml'), impacted);
  assert.deepEqual(affected('heft-plugins/a-plugin/README.md', 'packages/shared/src/x.ts'), impacted);
});

test('a plugin whose name starts like another is not affected', () => {
  const { packages: found } = findAffected({ changed: ['test-projects/a-plugin-more/cases.json'], impacted: [], rushSettings: false }, packages);
  assert.deepEqual(found, []);
});

test('what every plugin is tested with affects every plugin and the template', () => {
  const shared = [
    'test-projects/_base/spfx-1.24/package.json', 'scripts/test-project.mts', 'scripts/pack.mts', 'scripts/plugin-rules.mts', 'scripts/affected.mts',
    'common/scripts/install-run-rush.js', 'common/config/rush/pnpm-config.json', 'common/config/rush/command-line.json',
    '.github/workflows/pull-request.yml',
  ];
  for (const file of shared) {
    const affected = findAffected({ changed: [file], impacted: [], rushSettings: false }, packages);
    assert.deepEqual([affected.packages, affected.template], [packages, true], file);
  }
  assert.deepEqual(findAffected({ changed: ['rush.json'], impacted: [], rushSettings: true }, packages).packages, packages);
});

test('the template is tested when it changes', () => {
  for (const file of ['templates/heft-plugin/package.json', 'scripts/new-plugin.mts']) {
    assert.deepEqual(findAffected({ changed: [file], impacted: [], rushSettings: false }, packages), { ...NONE, template: true }, file);
  }
});

test('the site is tested when it, or a file it shows, changes', () => {
  const site = (file: string) => findAffected({ changed: [file], impacted: [], rushSettings: false }, packages).site;
  for (const file of [
    'site/src/App.tsx', 'heft-plugins/a-plugin/README.md', 'heft-plugins/a-plugin/RUNBOOK.md', 'heft-plugins/a-plugin/package.json',
    'heft-plugins/a-plugin/heft-plugin.json', 'heft-plugins/a-plugin/src/schemas/x.schema.json', '.release-please-manifest.json',
    'scripts/plugin-rules.mts', '.github/workflows/pull-request.yml',
  ]) {
    assert.ok(site(file), file);
  }
  for (const file of ['heft-plugins/a-plugin/src/x.ts', 'heft-plugins/a-plugin/CHANGELOG.md', 'docs/site.md', 'common/config/rush/pnpm-lock.yaml']) {
    assert.ok(!site(file), file);
  }
});

test("compares rush.json without its list of projects", () => {
  const rush = (pnpm: string, project: string) => `/* a */\n{\n  // b\n  "pnpmVersion": "${pnpm}",\n  "projects": [{ "packageName": "${project}" }]\n}`;
  assert.equal(settings(rush('10', 'a')), settings(rush('10', 'b')));
  assert.notEqual(settings(rush('10', 'a')), settings(rush('11', 'a')));
});

test("reads the projects from Rush's output, and fails without them", () => {
  const output = 'Installing {x}\n\n{\n  "projects": [\n    { "path": "heft-plugins/a-plugin" }\n  ]\n}\n';
  assert.deepEqual(readRushOutput(output), ['heft-plugins/a-plugin']);
  assert.throws(() => readRushOutput('Rush failed'), /Rush/);
});
