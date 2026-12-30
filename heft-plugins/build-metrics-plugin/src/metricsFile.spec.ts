import { spawn } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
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

  const build = (command: string): IBuildMetrics => ({ startedAt: new Date().toISOString(), command }) as IBuildMetrics;
  const commands = (): string[] =>
    JSON.parse(readFileSync(file, 'utf-8')).builds.map(({ command }: IBuildMetrics) => command);
  const failure = (code: string): Error => Object.assign(new Error(`${code}: made up`), { code });

  /** Starts `writers` real processes, which each add `count` builds. */
  async function write(writers: number, count: number): Promise<void> {
    // Node.js strips the types
    const source = new URL('./metricsFile.ts', import.meta.url).href;
    const script = `
      const { MetricsFile } = await import(${JSON.stringify(source)});
      const file = new MetricsFile(process.argv[1], 'metrics.json', 1000);
      for (let i = 0; i < ${count}; i++) file.add([{ startedAt: new Date().toISOString(), command: process.argv[2] + '-' + i }]);`;
    const codes = await Promise.all(
      Array.from(
        { length: writers },
        (_, index) =>
          new Promise((resolve, reject) => {
            const args = ['--input-type=module', '--disable-warning=ExperimentalWarning', '-e', script, file, `writer${index}`];
            const child = spawn(process.execPath, args, { stdio: 'inherit' });
            child.on('error', reject);
            child.on('exit', resolve);
          })
      )
    );
    expect(codes).toEqual(codes.map(() => 0));
    expect(new Set(commands()).size).toBe(writers * count);
    expect(readdirSync(root)).toEqual(['metrics.json']);
  }

  it('loses no build when several processes write at the same time', () => write(4, 25), 30_000);

  it('loses no build when they all find the lock of a killed build', async () => {
    mkdirSync(`${file}.lock`);
    await write(6, 10);
  }, 60_000);

  it.each([
    ['a file', () => writeFileSync(`${file}.lock`, '')],
    ['a folder with content', () => mkdirSync(`${file}.lock/content`, { recursive: true })]
  ])('names a lock that is %s at once, and leaves it alone', (_what, create) => {
    create();
    const start = Date.now();
    expect(() => new MetricsFile(file, 'metrics.json', 5).add([])).toThrow(/^metrics\.json\.lock .*Delete it/);
    expect(Date.now() - start).toBeLessThan(1000);
    expect(readdirSync(root)).toEqual(['metrics.json.lock']);
  });

  it.each(['EPERM', 'EACCES', 'EBUSY'])('tries again when Windows says %s for a moment', (code) => {
    const left = { mkdir: 2, rename: 2 };
    new MetricsFile(file, 'metrics.json', 5, {
      mkdirSync: (folder) => {
        if (left.mkdir-- > 0) throw failure(code);
        mkdirSync(folder);
      },
      renameSync: (from, to) => {
        if (left.rename-- > 0) throw failure(code);
        renameSync(from, to);
      }
    }).add([build('a')]);
    expect(left).toEqual({ mkdir: -1, rename: -1 });
    expect(commands()).toEqual(['a']);
    expect(readdirSync(root)).toEqual(['metrics.json']);
  });

  it('gives up after a while when the file stays open, and cleans up', () => {
    const renameSync = (): void => {
      throw failure('EBUSY');
    };
    expect(() => new MetricsFile(file, 'metrics.json', 5, { mkdirSync, renameSync }).add([])).toThrow(
      /^Could not write metrics\.json: EBUSY.*"outputFile" option/
    );
    expect(readdirSync(root)).toEqual([]);
  }, 30_000);

  // root can write everywhere
  const itAsUser = process.platform === 'win32' || process.getuid?.() === 0 ? it.skip : it;
  itAsUser('does not wait for a folder that is read-only', () => {
    chmodSync(root, 0o500);
    const start = Date.now();
    try {
      expect(() => new MetricsFile(file, 'metrics.json', 5).add([])).toThrow(/^Could not write metrics\.json: EACCES/);
    } finally {
      chmodSync(root, 0o700);
    }
    expect(Date.now() - start).toBeLessThan(1000);
  });
});
