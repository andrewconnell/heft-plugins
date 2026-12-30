import { existsSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import BuildMetricsPlugin, { type IBuildMetricsPluginOptions } from './BuildMetricsPlugin.js';
import { withFakeHeft, type IFakeHeft } from './fakeHeft.spec.util.js';
import type { IBuildMetricsFile } from './metricsFile.js';

const FILE = 'temp/build-metrics.json';
const create = (): BuildMetricsPlugin => new BuildMetricsPlugin();
const read = (heft: IFakeHeft, file: string = FILE): IBuildMetricsFile =>
  JSON.parse(readFileSync(path.join(heft.root, file), 'utf-8'));
const removeFile = (heft: IFakeHeft): void => rmSync(path.join(heft.root, FILE));
/** An earlier build, with a field that this version does not know. */
const EARLIER = { startedAt: '2026-01-02T03:04:05.000Z', command: 'earlier', note: 'keep' };
const writeEarlier = (heft: IFakeHeft): void => heft.write(FILE, JSON.stringify({ version: 1, builds: [EARLIER] }));

describe('BuildMetricsPlugin', () => {
  it('records the build, its phases and its tasks', async () => {
    await withFakeHeft(
      create,
      undefined,
      async (heft) => {
        const before = Date.now();
        await heft.run({
          phases: { build: [{ name: 'webpack-patch', status: 'NO OP' }, { name: 'typescript' }], test: [{ name: 'jest' }] }
        });
        const content = read(heft);
        expect(content).toEqual({
          version: 1,
          builds: [
            {
              startedAt: expect.stringMatching(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/),
              command: 'build',
              production: true,
              clean: true,
              result: 'success',
              durationMs: 1600,
              node: process.versions.node,
              heft: '1.3.2',
              phases: [
                {
                  name: 'build',
                  result: 'success',
                  durationMs: 1500,
                  tasks: [
                    { name: 'webpack-patch', result: 'skipped', durationMs: 250 },
                    { name: 'typescript', result: 'success', durationMs: 250 }
                  ]
                },
                { name: 'test', result: 'success', durationMs: 1500, tasks: [{ name: 'jest', result: 'success', durationMs: 250 }] }
              ]
            }
          ]
        });
        const started = Date.parse(content.builds[0]!.startedAt);
        expect(started).toBeGreaterThanOrEqual(before - 1602);
        expect(started).toBeLessThanOrEqual(Date.now() - 1600);
        expect(heft.lines).toEqual([`Recorded this build in ${FILE}: success, 1.6 s`]);
        expect(heft.errors).toEqual([]);
        expect(readdirSync(path.join(heft.root, 'temp'))).toEqual(['build-metrics.json']);
      },
      { production: true, clean: true }
    );
  });

  it('writes nothing private', async () => {
    await withFakeHeft(create, undefined, async (heft) => {
      await heft.run();
      const text = readFileSync(path.join(heft.root, FILE), 'utf-8');
      for (const secret of ['private', heft.root, os.homedir(), os.hostname(), os.userInfo().username]) {
        expect(text).not.toContain(secret);
      }
    });
  });

  it('records a failed build, with the task that failed', async () => {
    await withFakeHeft(create, undefined, async (heft) => {
      await heft.run({ phases: { build: [{ name: 'sass' }, { name: 'typescript', status: 'FAILURE' }] } });
      const [build] = read(heft).builds;
      expect(build).toMatchObject({ result: 'failure', phases: [{ name: 'build', result: 'failure' }] });
      expect(build!.phases[0]!.tasks.map(({ name, result }) => [name, result])).toEqual([
        ['sass', 'success'],
        ['typescript', 'failure']
      ]);
    });
  });

  it('records a failure that no task has', async () => {
    await withFakeHeft(create, undefined, async (heft) => {
      await heft.run({ failed: true });
      expect(read(heft).builds[0]!.result).toBe('failure');
    });
  });

  it.each([
    ['in a task', { phases: { build: [{ name: 'webpack', status: 'ABORTED' }] } }],
    ['between two tasks', { phases: { build: [{ name: 'sass' }] }, cancelled: true }],
    ['before the first phase', { phases: {} }]
  ])('records a build that was cancelled %s', async (_when, build) => {
    await withFakeHeft(create, undefined, async (heft) => {
      await heft.run(build);
      expect(read(heft).builds[0]!.result).toBe('aborted');
    });
  });

  it('adds to the earlier builds, and keeps as many as "history" says', async () => {
    await withFakeHeft(create, { history: 2 }, async (heft) => {
      writeEarlier(heft);
      await heft.run();
      expect(read(heft).builds).toEqual([EARLIER, expect.objectContaining({ command: 'build' })]);
      await heft.run({ failed: true });
      expect(read(heft).builds.map(({ result }) => result)).toEqual(['success', 'failure']);
    });
  });

  it('keeps 50 builds by default', async () => {
    await withFakeHeft(create, undefined, async (heft) => {
      const builds = Array.from({ length: 60 }, (_, index) => ({ startedAt: new Date(index).toISOString() }));
      heft.write(FILE, JSON.stringify({ version: 1, builds }));
      await heft.run();
      const kept = read(heft).builds;
      expect(kept).toHaveLength(50);
      expect(kept[0]).toEqual(builds[11]);
    });
  });

  it('keeps the earlier builds when the clean deletes the file, also when the build is killed', async () => {
    await withFakeHeft(create, undefined, async (heft) => {
      writeEarlier(heft);
      let during: unknown;
      await heft.run({
        clean: () => rmSync(path.join(heft.root, 'temp'), { recursive: true }),
        phases: { build: [{ name: 'typescript', during: () => (during = read(heft).builds) }] }
      });
      expect(during).toEqual([EARLIER]);
      expect(read(heft).builds).toHaveLength(2);
    });
  });

  it('keeps the earlier builds when the clean deletes the file and no task runs', async () => {
    await withFakeHeft(create, undefined, async (heft) => {
      writeEarlier(heft);
      await heft.run({ clean: () => removeFile(heft), phases: { build: [] } });
      expect(read(heft).builds.map(({ command }) => command)).toEqual(['earlier', 'build']);
    });
  });

  it.each([true, false])('keeps the earlier builds when another build starts right after the clean, watch: %s', async (watch) => {
    await withFakeHeft(
      create,
      undefined,
      async (heft) => {
        writeEarlier(heft);
        let during: unknown;
        await heft.start();
        await heft.round({
          // the other build finds no file, and writes an empty one
          clean: () => heft.write(FILE, JSON.stringify({ version: 1, builds: [] })),
          phases: { build: [{ name: 'typescript', during: () => (during = read(heft).builds) }] }
        });
        expect(during).toEqual([EARLIER]);
        expect(read(heft).builds[0]).toEqual(EARLIER);
      },
      { watch, clean: true }
    );
  });

  it('keeps the earlier builds when a later phase has the clean', async () => {
    await withFakeHeft(create, undefined, async (heft) => {
      writeEarlier(heft);
      let during: unknown;
      await heft.run({
        clean: () => removeFile(heft),
        cleanIn: 'build',
        phases: { prepare: [{ name: 'a' }], build: [{ name: 'b', during: () => (during = read(heft).builds) }] }
      });
      expect(during).toEqual([EARLIER]);
    });
  });

  it('in watch mode, keeps the earlier builds when no task runs, and not a file that the user deletes', async () => {
    await withFakeHeft(
      create,
      undefined,
      async (heft) => {
        writeEarlier(heft);
        await heft.start();
        await heft.round({ clean: () => removeFile(heft), phases: { build: [] } });
        expect(read(heft).builds).toEqual([EARLIER]);
      },
      { watch: true, clean: true }
    );
    await withFakeHeft(
      create,
      undefined,
      async (heft) => {
        writeEarlier(heft);
        await heft.start();
        await heft.round({ phases: { build: [{ name: 'a', during: () => removeFile(heft) }, { name: 'b' }] } });
        expect(existsSync(path.join(heft.root, FILE))).toBe(false);
      },
      { watch: true }
    );
  });

  it('keeps a build that another process recorded in the meantime', async () => {
    await withFakeHeft(create, undefined, async (heft) => {
      writeEarlier(heft);
      const other = { startedAt: '2026-01-03T00:00:00.000Z', command: 'other' };
      const during = (): void => heft.write(FILE, JSON.stringify({ version: 1, builds: [EARLIER, other] }));
      await heft.run({ phases: { build: [{ name: 'typescript', during }] } });
      expect(read(heft).builds.map(({ command }) => command)).toEqual(['earlier', 'other', 'build']);
    });
  });

  it('records nothing in watch mode, and keeps the file through a clean', async () => {
    await withFakeHeft(
      create,
      undefined,
      async (heft) => {
        writeEarlier(heft);
        await heft.start();
        await heft.round({ clean: () => removeFile(heft) });
        await heft.round({ failed: true });
        expect(read(heft).builds).toEqual([EARLIER]);
        expect(heft.lines).toEqual(['Builds in watch mode are not recorded.']);
        // a file that the user deletes later stays deleted
        removeFile(heft);
        await heft.round();
        expect(existsSync(path.join(heft.root, FILE))).toBe(false);
        expect(heft.errors).toEqual([]);
      },
      { watch: true, clean: true }
    );
  });

  it('in watch mode, reports a file that it cannot put back, and goes on', async () => {
    await withFakeHeft(
      create,
      undefined,
      async (heft) => {
        writeEarlier(heft);
        await heft.start();
        rmSync(path.join(heft.root, 'temp'), { recursive: true });
        heft.write('temp', 'a file with the name of the folder');
        await heft.round();
        expect(heft.errors).toEqual([expect.stringContaining(`Could not write ${FILE}`)]);
        await heft.round();
        expect(heft.errors).toHaveLength(1);
      },
      { watch: true }
    );
  });

  it.each<IBuildMetricsPluginOptions>([{ outputFile: 'package.json/a.json' }, { outputFile: 'src' }])(
    'fails before the build when it cannot write the file: %j',
    async (options) => {
      await withFakeHeft(create, options, async (heft) => {
        heft.write('package.json', '{}');
        heft.write('src/a.ts', '');
        const message = new RegExp(`^Could not write ${options.outputFile}: E.*"outputFile" option`);
        await expect(heft.start()).rejects.toThrow(message);
      });
    }
  );

  it('fails a good build when the file can no longer be written, and only reports it after a failed one', async () => {
    const files: IBuildMetricsPluginOptions = { outputFile: 'out/metrics.json' };
    const block = (heft: IFakeHeft) => (): void => {
      rmSync(path.join(heft.root, 'out'), { recursive: true });
      heft.write('out', '');
    };
    await withFakeHeft(create, files, async (heft) => {
      await expect(heft.run({ clean: block(heft) })).rejects.toThrow('Could not write out/metrics.json');
    });
    await withFakeHeft(create, files, async (heft) => {
      await heft.run({ clean: block(heft), failed: true });
      expect(heft.errors).toEqual([expect.stringContaining('Could not write out/metrics.json')]);
    });
  });

  it.each([
    ['', 'not valid JSON'],
    ['{"version": 1, "bui', 'not valid JSON'],
    ['null', 'other content'],
    ['[]', 'other content'],
    ['{"name": "my-project", "version": "1.0.0"}', 'other content'],
    ['{"version": 1, "builds": {}}', 'other content'],
    ['{"version": 1, "builds": [null]}', 'other content'],
    ['{"version": 2, "builds": []}', 'format version 2']
  ])('does not touch a damaged or foreign file: %s', async (text, reason) => {
    await withFakeHeft(create, undefined, async (heft) => {
      heft.write(FILE, text);
      await expect(heft.start()).rejects.toThrow(reason);
      await expect(heft.start()).rejects.toThrow(`${FILE} is not a file that this plugin can add to`);
      expect(readFileSync(path.join(heft.root, FILE), 'utf-8')).toBe(text);
      expect(readdirSync(path.join(heft.root, 'temp'))).toEqual(['build-metrics.json']);
    });
  });
});
