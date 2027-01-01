import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// heft-plugins/path-aliases-plugin loads lib/resolver.js of
// @andrewconnell/jest-config-spfx by its path, and calls its `sync`. Jest has
// room for one resolver, so that plugin's own one hands over to it. Its test
// project installs the published jest-config-spfx, and does not notice a
// change here. If this test fails, change src/jestResolver.ts of the plugin
// too, and keep versions working that people already have.

const FOLDER = join(import.meta.dirname, '../packages/jest-config-spfx');

interface Options {
  basedir: string;
  rootDir?: string;
  defaultResolver: (request: string, options: Options) => string;
}

const json = (file: string): Record<string, any> => JSON.parse(readFileSync(join(FOLDER, file), 'utf8')); // any: fields of two known files

test('jest-config-spfx publishes src/resolver.ts as lib/resolver.js', () => {
  const { compilerOptions } = json('tsconfig.json');
  assert.equal(compilerOptions.rootDir, 'src');
  assert.equal(compilerOptions.outDir, 'lib');
  const { files, exports } = json('package.json');
  assert.ok(files.includes('lib/'), 'npm gets lib/');
  assert.equal(exports['./package.json'], './package.json', 'the plugin finds the folder through package.json');
});

test('the resolver of jest-config-spfx has the sync function that path-aliases-plugin calls', async () => {
  const { sync } = (await import(join(FOLDER, 'src/resolver.ts'))) as { sync: (request: string, options: Options) => string };
  const rootDir = mkdtempSync(join(tmpdir(), 'jest-resolver-'));
  try {
    mkdirSync(join(rootDir, 'config'));
    mkdirSync(join(rootDir, 'lib-commonjs/loc'), { recursive: true });
    writeFileSync(join(rootDir, 'config/config.json'), '{ "localizedResources": { "MyStrings": "lib/loc/{locale}.js" } }');
    writeFileSync(join(rootDir, 'lib-commonjs/loc/en-us.js'), '');
    const options: Options = { basedir: rootDir, rootDir, defaultResolver: (request) => `default ${request}` };
    assert.equal(sync('MyStrings', options), join(rootDir, 'lib-commonjs/loc/en-us.js'));
    assert.equal(sync('lodash', options), 'default lodash');
  } finally {
    rmSync(rootDir, { recursive: true });
  }
});
