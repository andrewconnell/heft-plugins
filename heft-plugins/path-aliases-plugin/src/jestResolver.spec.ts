import { existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import { writeAliasesFile } from './aliasesFile.js';
import { sync } from './jestResolver.js';

let root: string;
beforeEach(() => void (root = mkdtempSync(path.join(tmpdir(), 'jest-resolver-'))));
afterEach(() => rmSync(root, { recursive: true }));

function write(...files: string[]): void {
  for (const file of files) {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    writeFileSync(path.join(root, file), '');
  }
}

/** Finds files by path as Jest does, and returns every other name as it is. */
function defaultResolver(request: string, { basedir }: { basedir: string }): string {
  if (!/^[./]|^\w:/.test(request)) return `package ${request}`;
  const file = ['', '.js', '.css'].map((extension) => path.resolve(basedir, request) + extension).find((one) => existsSync(one));
  if (!file) throw Object.assign(new Error(`Cannot find ${request}`), { code: 'MODULE_NOT_FOUND' });
  return path.relative(root, file).replaceAll('\\', '/');
}

const resolve = (request: string, folder: string = 'lib-commonjs/webparts'): string =>
  sync(request, { basedir: path.join(root, folder), rootDir: root, defaultResolver });

const ALIASES = [
  { name: '@Store/*', targets: [{ file: 'gone/*', compiled: true }, { file: 'store/*', compiled: true }] },
  { name: 'react', targets: [{ file: 'types/react', compiled: true }] }
];

describe('the Jest resolver', () => {
  it('finds the CommonJS output, and tries the next target', () => {
    writeAliasesFile(root, ALIASES);
    write('lib-commonjs/store/Store.js', 'lib-commonjs/store/Card.module.scss.css', 'lib/store/Store.js');
    expect(resolve('@Store/Store')).toBe('lib-commonjs/store/Store.js');
    expect(resolve('@Store/Card.module.scss')).toBe('lib-commonjs/store/Card.module.scss.css');
  });

  it('goes on to installed packages when no target exists, and when no alias matches', () => {
    writeAliasesFile(root, ALIASES);
    expect(resolve('react')).toBe('package react');
    expect(resolve('lodash')).toBe('package lodash');
  });

  it('leaves the imports of installed packages alone', () => {
    writeAliasesFile(root, ALIASES);
    write('lib-commonjs/store/Store.js');
    expect(resolve('@Store/Store', 'node_modules/other/lib')).toBe('package @Store/Store');
  });

  it('leaves the imports of linked packages outside the project alone', () => {
    writeAliasesFile(root, ALIASES);
    write('lib-commonjs/store/Store.js');
    const linked = mkdtempSync(path.join(tmpdir(), 'linked-'));
    try {
      write('node_modules/other.txt');
      symlinkSync(linked, path.join(root, 'node_modules/linked'), 'junction');
      for (const basedir of [linked, path.join(root, 'node_modules/linked')]) {
        expect(sync('@Store/Store', { basedir, rootDir: root, defaultResolver })).toBe('package @Store/Store');
      }
    } finally {
      rmSync(linked, { recursive: true });
    }
  });

  it('fails when jest-config-spfx is there without its resolver', () => {
    writeAliasesFile(root, ALIASES);
    const folder = path.join(root, 'node_modules/@andrewconnell/jest-config-spfx');
    mkdirSync(folder, { recursive: true });
    writeFileSync(path.join(folder, 'package.json'), '{}');
    expect(() => resolve('lodash')).toThrow(
      '@andrewconnell/heft-path-aliases-plugin needs lib/resolver.js of @andrewconnell/jest-config-spfx, and the installed version does not have it. Update both packages.'
    );
  });

  it('gives the mocked module for an import of its mock, as the resolver of Heft does', () => {
    writeAliasesFile(root, ALIASES);
    write('lib-commonjs/store/Store.js', 'lib-commonjs/store/__mocks__/Store.js');
    expect(resolve('@Store/__mocks__/Store')).toBe('lib-commonjs/store/Store.js');
    expect(resolve('./__mocks__/Store', 'lib-commonjs/store')).toBe('lib-commonjs/store/Store.js');
  });

  it('hands over to the resolver of jest-config-spfx when the project has it', () => {
    writeAliasesFile(root, ALIASES);
    const folder = path.join(root, 'node_modules/@andrewconnell/jest-config-spfx');
    mkdirSync(path.join(folder, 'lib'), { recursive: true });
    writeFileSync(path.join(folder, 'package.json'), '{ "exports": { "./package.json": "./package.json" } }');
    writeFileSync(path.join(folder, 'lib/resolver.js'), 'exports.sync = (request) => `strings ${request}`;');
    expect(resolve('HelloWorldWebPartStrings')).toBe('strings HelloWorldWebPartStrings');
  });

  it('needs no aliases while Jest reads its config', () => {
    expect(sync('some-package', { basedir: root, defaultResolver })).toBe('package some-package');
  });

  it('says what to do when the plugin did not run', () => {
    expect(() => resolve('@Store/Store')).toThrow('temp/heft-path-aliases-plugin.json does not exist. Add the task of the plugin to config/heft.json');
  });
});
