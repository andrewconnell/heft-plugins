import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import { readValues, type IDefinePluginOptions } from './values.js';

describe('readValues', () => {
  let root: string;
  let before: NodeJS.ProcessEnv;

  beforeEach(() => {
    root = mkdtempSync(path.join(tmpdir(), 'define-'));
    before = { ...process.env };
  });
  afterEach(() => {
    rmSync(root, { recursive: true });
    for (const name of Object.keys(process.env)) if (!(name in before)) delete process.env[name];
  });

  const read = (options: IDefinePluginOptions, file: string | Buffer = '', env: Record<string, string> = {}): object => {
    writeFileSync(path.join(root, 'app.env'), file);
    Object.assign(process.env, env);
    return Object.fromEntries(readValues(root, { envFile: 'app.env', ...options }).values);
  };
  const failure = (work: () => unknown): string => {
    try {
      work();
    } catch (error) {
      return (error as Error).message;
    }
    throw new Error('It should fail');
  };

  it('reads the forms that an env file can have', () => {
    const file = [
      '# comment',
      'WEBPACK__A=plain # comment',
      'export WEBPACK__B="with # and spaces"\r',
      "WEBPACK__C='single'",
      'WEBPACK__D="two',
      'lines"',
      'WEBPACK__E=a=b',
      'WEBPACK__F=',
      'WEBPACK__G=${WEBPACK__A}',
      'OTHER=no'
    ].join('\n');
    expect(read({}, file)).toEqual({
      WEBPACK__A: 'plain',
      WEBPACK__B: 'with # and spaces',
      WEBPACK__C: 'single',
      WEBPACK__D: 'two\nlines',
      WEBPACK__E: 'a=b',
      WEBPACK__F: '',
      WEBPACK__G: '${WEBPACK__A}'
    });
  });

  it('lets the environment win over the file, also when it is empty', () => {
    const file = 'WEBPACK__A=file\nWEBPACK__B=file\nWEBPACK__C=file\nAPI=file';
    const env = { WEBPACK__A: 'environment', WEBPACK__B: '', API: 'environment' };
    expect(read({ map: { MAPPED: 'API' } }, file, env)).toEqual({
      WEBPACK__A: 'environment',
      WEBPACK__B: '',
      WEBPACK__C: 'file',
      MAPPED: 'environment'
    });
    // the file does not change the environment of the build
    expect(process.env.WEBPACK__C).toBeUndefined();
  });

  it('lets a mapped name win over one with the prefix', () => {
    expect(read({ map: { WEBPACK__A: 'API' } }, 'WEBPACK__A=prefix\nAPI=map')).toEqual({ WEBPACK__A: 'map' });
  });

  it('does not take what every object has for a variable', () => {
    expect(read({ map: { A: 'constructor', B: 'toString' } })).toEqual({ A: undefined, B: undefined });
  });

  it('reads a file with a byte order mark', () => {
    expect(read({}, '\uFEFFWEBPACK__A=1')).toEqual({ WEBPACK__A: '1' });
  });

  it('accepts required variables from the environment, the file and the map', () => {
    const options = { map: { API: 'MY_API' }, required: ['WEBPACK__A', 'WEBPACK__B', 'MY_API'] };
    expect(read(options, 'WEBPACK__A=1\nMY_API=2', { WEBPACK__B: '3' })).toEqual({ WEBPACK__A: '1', WEBPACK__B: '3', API: '2' });
  });

  it('names every required variable that is not set or is empty', () => {
    const options = { map: { API: 'MY_API' }, required: ['WEBPACK__A', 'WEBPACK__B', 'MY_API'] };
    const message = failure(() => read(options, 'WEBPACK__A=hidden-value\nWEBPACK__B='));
    expect(message).toMatch(/"required" option .*: WEBPACK__B, MY_API\. Set them in the environment or in app\.env\.$/);
    expect(message).not.toContain('hidden-value');
  });

  it.each([
    ['has no prefix and is not mapped', 'MY_API'],
    ['is the name in the code', 'API'],
    ['cannot be a name in code', 'WEBPACK__A-B']
  ])('fails when a required name %s', (_what, name) => {
    const message = failure(() => read({ map: { API: 'OTHER' }, required: [name] }, `${name}=hidden-value`));
    expect(message).toContain(`"required" option of heft-define-plugin has names that the code would not get: ${name}. `);
    expect(message).not.toContain('hidden-value');
  });

  it.each(['A-B', '1A', 'A.', 'A..B', 'A B', ''])('fails when "map" has the name "%s"', (name) => {
    expect(failure(() => read({ map: { [name]: 'API' } }))).toContain(`names that code cannot use: ${name}. `);
  });

  it('fails when "map" gives the name of a required variable to another one', () => {
    const file = 'WEBPACK__A=hidden-value\nAPI=hidden-value';
    const message = failure(() => read({ map: { WEBPACK__A: 'API' }, required: ['WEBPACK__A'] }, file));
    expect(message).toContain('names that the code would not get: WEBPACK__A. ');
    expect(message).not.toContain('hidden-value');
    expect(read({ map: { WEBPACK__A: 'WEBPACK__A' }, required: ['WEBPACK__A'] }, 'WEBPACK__A=1')).toEqual({ WEBPACK__A: '1' });
  });

  it('accepts a required name that code cannot have when it is mapped', () => {
    expect(read({ map: { A: 'WEBPACK__A-B' }, required: ['WEBPACK__A-B'] }, 'WEBPACK__A-B=1')).toEqual({ A: '1' });
    expect(readValues(root, { envFile: 'app.env', map: { A: 'WEBPACK__A-B' } }).unusable).toEqual([]);
  });

  it('names the option when the file does not exist or is a folder', () => {
    expect(failure(() => read({ envFile: 'gone.env' }))).toMatch(/"envFile" option .*"gone\.env", and that file does not exist/);
    mkdirSync(path.join(root, 'folder'));
    expect(failure(() => read({ envFile: 'folder' }))).toMatch(/"envFile" option .*"folder", and that file cannot be read \(EISDIR\)/);
  });

  it('names the option, and shows no text, when the file is not UTF-8', () => {
    // what `echo A=b > app.env` writes in Windows PowerShell
    const message = failure(() => read({}, Buffer.from('\uFEFFWEBPACK__A=hidden-value', 'utf16le')));
    expect(message).toMatch(/"envFile" option .*"app\.env", and that file is not UTF-8 text/);
    expect(message).not.toMatch(/hidden|WEBPACK__/);
  });

  it('ignores a line that is not NAME=value, and shows it in no message', () => {
    const file = 'WEBPACK__A hidden-value\nWEBPACK__B=1';
    expect(read({}, file)).toEqual({ WEBPACK__B: '1' });
    expect(failure(() => read({ required: ['WEBPACK__A'] }, file))).not.toContain('hidden-value');
  });
});
