import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import { HeftConfiguration } from '@rushstack/heft';
import { reloadPackageJson } from './heftCache.js';

it('makes the real Heft read package.json again', () => {
  const root = mkdtempSync(path.join(tmpdir(), 'heft-cache-'));
  try {
    const write = (version: string): void => writeFileSync(path.join(root, 'package.json'), JSON.stringify({ name: 'app', version }));
    write('1.0.0');
    const { StringBufferTerminalProvider } = createRequire(createRequire(import.meta.url).resolve('@rushstack/heft'))('@rushstack/terminal') as {
      StringBufferTerminalProvider: new () => never;
    };
    const heft = HeftConfiguration.initialize({ cwd: root, terminalProvider: new StringBufferTerminalProvider(), numberOfCores: 1 });
    expect(heft.projectPackageJson.version).toBe('1.0.0');
    write('2.0.0');
    expect(heft.projectPackageJson.version).toBe('1.0.0');
    expect(() => reloadPackageJson(heft, '3.0.0')).toThrow('Heft has 2.0.0');
    reloadPackageJson(heft, '2.0.0');
    expect(heft.projectPackageJson.version).toBe('2.0.0');
  } finally {
    rmSync(root, { recursive: true });
  }
});
