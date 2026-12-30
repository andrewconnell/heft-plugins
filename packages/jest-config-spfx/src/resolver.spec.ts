import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { parseJson, sync } from './resolver';

describe('the resolver', () => {
  let rootDir: string;
  const write = (path: string, text = ''): void => {
    mkdirSync(dirname(join(rootDir, path)), { recursive: true });
    writeFileSync(join(rootDir, path), text);
  };
  const config = (localizedResources: unknown): void => write('config/config.json', JSON.stringify({ localizedResources }));
  /** What Jest's own resolver gets shows up as `jest:<request>`. */
  const resolve = (request: string): string => sync(request, { rootDir, defaultResolver: (name) => `jest:${name}` });

  beforeEach(() => {
    rootDir = mkdtempSync(join(tmpdir(), 'resolver-'));
  });
  afterEach(() => rmSync(rootDir, { recursive: true }));

  it('finds the CommonJS copy of the English strings', () => {
    config({ HelloStrings: 'lib/webparts/hello/loc/{locale}.js', DottedStrings: './lib/webparts/hello/loc/{locale}.js' });
    write('lib/webparts/hello/loc/en-us.js');
    write('lib-commonjs/webparts/hello/loc/de-de.js');
    write('lib-commonjs/webparts/hello/loc/en-us.js');
    expect(resolve('HelloStrings')).toBe(join(rootDir, 'lib-commonjs/webparts/hello/loc/en-us.js'));
    expect(resolve('DottedStrings')).toBe(join(rootDir, 'lib-commonjs/webparts/hello/loc/en-us.js'));
  });

  it('finds strings in a package', () => {
    config({ ControlStrings: 'node_modules/@pnp/spfx-controls-react/lib/loc/{locale}.js' });
    write('node_modules/@pnp/spfx-controls-react/lib/loc/en-us.js');
    expect(resolve('ControlStrings')).toBe(join(rootDir, 'node_modules/@pnp/spfx-controls-react/lib/loc/en-us.js'));
  });

  it('takes the first language when there is no English, and ignores other files', () => {
    config({ HelloStrings: 'lib/loc/{locale}.js' });
    for (const file of ['nl-nl.js', 'fr-fr.js', 'a.d.ts', 'fr-fr.js.map']) write(`lib-commonjs/loc/${file}`);
    expect(resolve('HelloStrings')).toBe(join(rootDir, 'lib-commonjs/loc/fr-fr.js'));
  });

  it('names the setting when the file does not exist', () => {
    config({ HelloStrings: 'lib/loc/{locale}.js', FixedStrings: 'lib/fixed.js' });
    expect(() => resolve('HelloStrings')).toThrow(/"HelloStrings".*localizedResources.*config\/config\.json.*lib\/loc\/\{locale\}\.js/);
    expect(() => resolve('FixedStrings')).toThrow(/"FixedStrings"/);
  });

  it('leaves everything else to Jest', () => {
    expect(resolve('react')).toBe('jest:react');
    config({ HelloStrings: 'lib/loc/{locale}.js' });
    for (const request of ['react', './HelloStrings', 'toString', '../a/__mocks__/b/c', 'pkg/__mocks__/a']) {
      expect(resolve(request)).toBe(`jest:${request}`);
    }
    write('config/config.json', '{}');
    expect(resolve('react')).toBe('jest:react');
  });

  it('works before Jest knows the project, which is when it reads its config', () => {
    expect(sync('/a/setup.js', { defaultResolver: (name) => name })).toBe('/a/setup.js');
  });

  it('gives a manual mock and the module it replaces the same path, as Heft does', () => {
    expect(resolve('./__mocks__/Thing')).toBe('jest:./Thing');
    expect(resolve('../a/__mocks__/Thing.js')).toBe('jest:../a/Thing.js');
  });

  it('reads config.json again after a change, as in watch mode', () => {
    config({});
    expect(resolve('HelloStrings')).toBe('jest:HelloStrings');
    config({ HelloStrings: 'lib/loc/{locale}.js' });
    utimesSync(join(rootDir, 'config/config.json'), new Date(), new Date(Date.now() + 5000));
    write('lib-commonjs/loc/en-us.js');
    expect(resolve('HelloStrings')).toContain('en-us.js');
  });

  it('names the file when it is not JSON', () => {
    write('config/config.json', '{ nope');
    expect(() => resolve('react')).toThrow(/config\/config\.json/);
  });

  it('reads JSON with comments', () => {
    const text = '\uFEFF{ // one\n "a": "https://x/*y*/", /* two\n */ "b": ["\\"//,]", 1,], "c": "d,}",\n}';
    expect(parseJson(text)).toEqual({ a: 'https://x/*y*/', b: ['"//,]', 1], c: 'd,}' });
  });
});
