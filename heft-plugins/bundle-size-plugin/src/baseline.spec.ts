import { linkSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import { readBaseline, writeBaseline } from './baseline.js';

describe('writeBaseline', () => {
  let folder = '';
  beforeEach(() => (folder = mkdtempSync(path.join(tmpdir(), 'baseline-'))));
  afterEach(() => rmSync(folder, { recursive: true }));

  it('replaces the file in one step, and leaves no other file', () => {
    const file = path.join(folder, 'sizes.json');
    writeFileSync(file, '{}');
    const old = path.join(folder, 'link.json');
    // Another process that has the old file open must not see half of the new one.
    linkSync(file, old);
    writeBaseline(file, { production: new Map([['b', 2], ['a', 1]]) });
    expect(readFileSync(old, 'utf-8')).toBe('{}');
    expect(readFileSync(file, 'utf-8')).toBe('{\n  "production": {\n    "a": 1,\n    "b": 2\n  }\n}\n');
    expect(readdirSync(folder).sort()).toEqual(['link.json', 'sizes.json']);
    expect(readBaseline(file).production?.get('b')).toBe(2);
  });

  it('removes its temporary file when it cannot replace the baseline', () => {
    const file = path.join(folder, 'sizes.json');
    mkdirSync(path.join(file, 'full'), { recursive: true });
    expect(() => writeBaseline(file, {})).toThrow();
    expect(readdirSync(folder)).toEqual(['sizes.json']);
  });
});
