import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { packPackage } from './pack.mts';

/** Packs a small package that holds `files`, and returns the result. */
function pack(files: string[], pkg: object = {}, folder = 'heft-plugins/x-plugin'): string {
  const root = mkdtempSync(join(tmpdir(), 'pack-'));
  try {
    const dir = join(root, folder);
    mkdirSync(join(dir, 'lib'), { recursive: true });
    writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: 'x', version: '1.0.0', main: 'lib/index.js', files: ['lib/', 'extra.txt'], ...pkg }));
    for (const file of files) {
      mkdirSync(dirname(join(dir, file)), { recursive: true });
      writeFileSync(join(dir, file), '');
    }
    const out = join(root, 'out');
    const tarball = packPackage(root, folder, out);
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

const RIG = { main: undefined, files: ['profiles/'] };
const PROFILE = 'profiles/default/config/heft.json';

test('packs the profiles of a rig in packages/', () => {
  assert.match(pack([PROFILE, 'README.md'], RIG, 'packages/x-rig'), /out\/x-1\.0\.0\.tgz$/);
});

test('refuses profiles in a Heft plugin', () => {
  assert.throws(() => pack([PROFILE], RIG), /profiles\/default\/config\/heft\.json/);
});

test('refuses a file in profiles that is not JSON', () => {
  assert.throws(() => pack([PROFILE, 'profiles/default/run.js'], RIG, 'packages/x-rig'), /run\.js/);
});
