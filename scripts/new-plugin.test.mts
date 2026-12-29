import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createPlugin } from './new-plugin.mts';
import { checkPackage, checkRegistration } from './plugin-rules.mts';
import { checkTestProject } from './test-project.mts';

const ROOT = join(import.meta.dirname, '..');
const REGISTRIES = ['rush.json', 'release-please-config.json', '.release-please-manifest.json'];

function withRepo(use: (root: string) => void): void {
  const root = mkdtempSync(join(tmpdir(), 'new-plugin-'));
  try {
    for (const path of [...REGISTRIES, 'templates']) cpSync(join(ROOT, path), join(root, path), { recursive: true });
    use(root);
  } finally {
    rmSync(root, { recursive: true });
  }
}

test('creates a registered plugin that meets the rules, apart from its TODOs', () => {
  withRepo((root) => {
    createPlugin(root, 'path-aliases', 'Uses "paths" from tsconfig.json.');
    const folder = 'heft-plugins/path-aliases-plugin';
    const problems = checkPackage(root, folder);
    assert.ok(problems.every((problem) => problem.includes('TODO')), problems.join('\n'));
    assert.deepEqual(checkRegistration(root), []);
    assert.deepEqual(checkTestProject(root, folder), []);

    const pkg = JSON.parse(readFileSync(join(root, folder, 'package.json'), 'utf8'));
    assert.equal(pkg.name, '@andrewconnell/heft-path-aliases-plugin');
    assert.equal(pkg.description, 'Uses "paths" from tsconfig.json.');
    assert.ok(existsSync(join(root, folder, 'src/PathAliasesPlugin.ts')));

    for (const dir of [folder, 'test-projects/path-aliases-plugin']) {
      for (const entry of readdirSync(join(root, dir), { recursive: true, withFileTypes: true })) {
        const path = join(entry.parentPath, entry.name);
        assert.doesNotMatch(path, /\{\{/);
        if (entry.isFile()) assert.doesNotMatch(readFileSync(path, 'utf8'), /\{\{/, path);
      }
    }
  });
});

test('keeps the comments in rush.json', () => {
  withRepo((root) => {
    const comments = (text: string) => text.match(/^\s*\/\/.*$/gm) ?? [];
    const before = comments(readFileSync(join(root, 'rush.json'), 'utf8'));
    createPlugin(root, 'x', 'X.');
    assert.deepEqual(comments(readFileSync(join(root, 'rush.json'), 'utf8')), before);
  });
});

test('writes nothing when it cannot finish', () => {
  withRepo((root) => {
    writeFileSync(join(root, 'rush.json'), '{}');
    assert.throws(() => createPlugin(root, 'x', 'X.'), /rush\.json/);
    assert.ok(!existsSync(join(root, 'heft-plugins')));
    assert.doesNotMatch(readFileSync(join(root, 'release-please-config.json'), 'utf8'), /heft-x-plugin/);
  });
});

test('refuses a description of more than one line', () => {
  withRepo((root) => assert.throws(() => createPlugin(root, 'x', 'X.\nY.'), /one sentence/));
});

test('refuses a bad name and a plugin that exists', () => {
  withRepo((root) => {
    for (const name of ['', 'heft-x', 'x-plugin', 'Path', '../x', 'webpack', 'lint']) {
      assert.throws(() => createPlugin(root, name, 'X.'), /name/, name);
    }
    createPlugin(root, 'x', 'X.');
    assert.throws(() => createPlugin(root, 'x', 'X.'), /exists/);
  });
});
