import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import { MetricsFile, type IBuildMetrics } from './metricsFile.js';

describe('MetricsFile', () => {
  let root: string;
  let file: string;
  beforeEach(() => {
    root = mkdtempSync(path.join(tmpdir(), 'metrics-file-'));
    file = path.join(root, 'metrics.json');
  });
  afterEach(() => rmSync(root, { recursive: true }));

  it('loses no build when several processes write at the same time', async () => {
    // Each writer is a real process. Node.js strips the types.
    const source = new URL('./metricsFile.ts', import.meta.url).href;
    const script = `
      const { MetricsFile } = await import(${JSON.stringify(source)});
      const file = new MetricsFile(process.argv[1], 'metrics.json', 1000);
      for (let i = 0; i < 25; i++) file.add([{ startedAt: new Date().toISOString(), command: process.argv[2] + '-' + i }]);`;
    const codes = await Promise.all(
      ['a', 'b', 'c', 'd'].map(
        (name) =>
          new Promise((resolve, reject) => {
            const child = spawn(process.execPath, ['--input-type=module', '--disable-warning=ExperimentalWarning', '-e', script, file, name], { stdio: 'inherit' });
            child.on('error', reject);
            child.on('exit', resolve);
          })
      )
    );
    expect(codes).toEqual([0, 0, 0, 0]);
    const { builds } = JSON.parse(readFileSync(file, 'utf-8'));
    expect(new Set(builds.map(({ command }: IBuildMetrics) => command)).size).toBe(100);
  }, 30_000);

  it('goes on after a while when a killed build left its lock', () => {
    mkdirSync(`${file}.lock`);
    new MetricsFile(file, 'metrics.json', 5).add([{ startedAt: '2026' } as IBuildMetrics]);
    expect(JSON.parse(readFileSync(file, 'utf-8')).builds).toHaveLength(1);
    expect(existsSync(`${file}.lock`)).toBe(false);
  }, 30_000);
});
