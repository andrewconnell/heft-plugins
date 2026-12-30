import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import type { HeftConfiguration, IHeftLifecyclePlugin, IHeftLifecycleSession } from '@rushstack/heft';

// A stand-in for Heft that runs a lifecycle plugin on real files, in the
// order and with the data of Heft 1.1.2 and 1.3.2. The `jest` global does
// not exist when Jest runs in ESM mode, so there is no jest.fn().

export interface IFakeTask {
  name: string;
  /** Heft's own status. The default is SUCCESS. */
  status?: string;
  /** Runs while the task runs. */
  during?: () => void;
}

export interface IFakeBuild {
  /** The tasks that run, by phase. */
  phases?: Record<string, IFakeTask[]>;
  /** What the clean does, when its phase starts. */
  clean?: () => void;
  /** The phase that has the clean. The default is the first one. */
  cleanIn?: string;
  /** Heft reports an error, also one that no task has. */
  failed?: boolean;
  /** Ctrl+C before every task of the last phase ran. */
  cancelled?: boolean;
}

export interface IFakeHeft {
  /** The temporary project folder. */
  root: string;
  errors: string[];
  lines: string[];
  write(file: string, text: string): void;
  /** The start of Heft, which happens once. */
  start(): Promise<void>;
  /** One build, or one round of watch mode. */
  round(build?: IFakeBuild): Promise<void>;
  /** The start and one build. */
  run(build?: IFakeBuild): Promise<void>;
}

interface IFakeParameters {
  production?: boolean;
  clean?: boolean;
  watch?: boolean;
}

/** Applies `plugin` to a new project, then calls `use`. */
export async function withFakeHeft<TOptions extends object>(
  createPlugin: () => IHeftLifecyclePlugin<TOptions>,
  options: TOptions | undefined,
  use: (heft: IFakeHeft) => Promise<void>,
  parameters: IFakeParameters = {}
): Promise<void> {
  const root = mkdtempSync(path.join(tmpdir(), 'fake-heft-'));
  const taps = new Map<string, (hookOptions: unknown) => unknown>();
  const hook = (name: string): object => {
    const tap = (_name: string, callback: (hookOptions: unknown) => unknown): unknown => taps.set(name, callback);
    return { tap, tapPromise: tap };
  };
  const call = (name: string, hookOptions?: unknown): unknown => taps.get(name)?.(hookOptions);

  const heft: IFakeHeft = {
    root,
    errors: [],
    lines: [],
    write: (file, text) => {
      mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
      writeFileSync(path.join(root, file), text);
    },
    start: async () => {
      // each run of Heft is a new process, with a new plugin
      createPlugin().apply(session, { buildFolderPath: root, heftPackageJson: { version: '1.3.2' } } as HeftConfiguration, options);
      await call('toolStart');
    },
    round: async ({ phases = { build: [{ name: 'typescript' }] }, clean, cleanIn, failed = false, cancelled = false } = {}) => {
      const names = Object.keys(phases);
      let hasFailures = false;
      for (const [index, [phaseName, tasks]] of Object.entries(phases).entries()) {
        const phase = { phaseName };
        const statuses = tasks.map(({ status }) => status);
        hasFailures ||= statuses.includes('FAILURE');
        const cutShort = cancelled && index === names.length - 1;
        call('phaseStart', {
          operation: {
            metadata: { phase },
            duration: 1.5,
            // Heft counts a task that never ran as not finished
            finished: !statuses.includes('FAILURE') && !cutShort,
            hasFailures: statuses.includes('FAILURE'),
            hasCancellations: statuses.includes('ABORTED')
          }
        });
        if (phaseName === (cleanIn ?? names[0])) clean?.();
        for (const { name, status = 'SUCCESS', during } of tasks) {
          const operation = {
            metadata: { task: { taskName: name, parentPhase: phase } },
            state: { status, stopwatch: { duration: 0.25 } }
          };
          call('taskStart', { operation });
          during?.();
          call('taskFinish', { operation });
        }
      }
      await call('recordMetrics', {
        metricName: 'inner_loop_heft',
        metricData: {
          command: 'build',
          encounteredError: failed || hasFailures,
          taskTotalExecutionMs: 1600.4,
          machineProcessor: 'private-processor',
          commandParameters: { '--locale': 'private-value' }
        }
      });
    },
    run: async (build) => {
      await heft.start();
      await heft.round(build);
    }
  };

  const session = {
    parameters: { production: false, clean: false, watch: false, ...parameters },
    hooks: Object.fromEntries(
      ['toolStart', 'phaseStart', 'taskStart', 'taskFinish', 'recordMetrics'].map((name) => [name, hook(name)])
    ),
    logger: {
      emitError: (error: Error) => heft.errors.push(error.message),
      terminal: { writeLine: (text: string) => heft.lines.push(text) }
    }
  } as unknown as IHeftLifecycleSession;

  try {
    await use(heft);
  } finally {
    rmSync(root, { recursive: true });
  }
}
