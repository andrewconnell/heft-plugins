import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { packPackage } from './pack.mts';
import { releasedFolders } from './first-publish.mts';

/** Packs a small package that holds `files`, and returns the result. */
function pack(files: string[], pkg: object = {}): string {
  const root = mkdtempSync(join(tmpdir(), 'pack-'));
  try {
    const dir = join(root, 'heft-plugins/x-plugin');
    mkdirSync(join(dir, 'lib'), { recursive: true });
    writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: 'x', version: '1.0.0', main: 'lib/index.js', files: ['lib/', 'extra.txt'], ...pkg }));
    for (const file of files) writeFileSync(join(dir, file), '');
    const out = join(root, 'out');
    const tarball = packPackage(root, 'heft-plugins/x-plugin', out);
    assert.ok(existsSync(tarball));
    return tarball;
  } finally {
    rmSync(root, { recursive: true });
  }
}

test('packs a built package into a new folder', () => {
  assert.match(pack(['lib/index.js', 'README.md']), /out\/x-1\.0\.0\.tgz$/);
});

test('refuses a package that was not built', () => {
  assert.throws(() => pack(['README.md']), /lib\/index\.js.*build/);
});

test('refuses a file that npm should not get', () => {
  assert.throws(() => pack(['lib/index.js', 'extra.txt']), /extra\.txt/);
});

test('refuses compiled tests', () => {
  assert.throws(() => pack(['lib/index.js', 'lib/index.spec.js']), /index\.spec\.js/);
});

test('a package is released once its version is past 0.0.0', () => {
  assert.deepEqual(releasedFolders({ a: '0.0.0', b: '0.1.0' }), ['b']);
});
