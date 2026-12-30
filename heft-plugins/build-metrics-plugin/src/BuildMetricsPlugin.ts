import * as path from 'node:path';
import type {
  HeftConfiguration,
  IHeftLifecyclePlugin,
  IHeftLifecycleSession,
  IHeftPhaseStartHookOptions,
  IMetricsData
} from '@rushstack/heft';
import { MetricsFile, type IBuildMetrics, type IStepMetrics, type Result } from './metricsFile.js';

export const PLUGIN_NAME: string = 'build-metrics-plugin';

const DEFAULT_OUTPUT_FILE: string = 'temp/build-metrics.json';
const DEFAULT_HISTORY: number = 50;

/** Every option is described in the JSON schema, which Heft checks. */
export interface IBuildMetricsPluginOptions {
  outputFile?: string;
  history?: number;
}

/** Heft's own record of a phase, which it keeps up to date. */
type PhaseRecord = IHeftPhaseStartHookOptions['operation'];

/** Heft's status for a task that ran, as this plugin's result. */
function toResult(status: string | undefined): Result {
  switch (status) {
    case 'FAILURE':
      return 'failure';
    case 'ABORTED':
      return 'aborted';
    case 'NO OP':
    case 'SKIPPED':
      return 'skipped';
    default:
      return 'success';
  }
}

function phaseResult(record: PhaseRecord): Result {
  if (record.hasFailures) return 'failure';
  return record.hasCancellations || !record.finished ? 'aborted' : 'success';
}

const toMs = (seconds: number): number => Math.round(seconds * 1000);

// A lifecycle plugin and not a task plugin: Heft skips a task when one
// before it fails, and a failed build must be recorded too. See ADR 0017.
export default class BuildMetricsPlugin implements IHeftLifecyclePlugin<IBuildMetricsPluginOptions> {
  public apply(
    { hooks, logger, parameters }: IHeftLifecycleSession,
    { buildFolderPath, heftPackageJson }: HeftConfiguration,
    options: IBuildMetricsPluginOptions = {}
  ): void {
    const { outputFile = DEFAULT_OUTPUT_FILE, history = DEFAULT_HISTORY } = options;
    const file = new MetricsFile(path.resolve(buildFolderPath, outputFile), outputFile, history);

    // SPFx's clean deletes temp/*.json when the build phase starts. Keep
    // the earlier builds in memory until they are in the file again.
    let earlier: IBuildMetrics[] = [];
    let failed = false;
    const phases = new Map<string, { record: PhaseRecord; tasks: IStepMetrics[]; saved: boolean }>();

    // This runs before the clean. It also writes the file, so that a file
    // that cannot be written fails the build now and not a minute later.
    hooks.toolStart.tapPromise(PLUGIN_NAME, async () => {
      earlier = file.add([]);
      if (parameters.watch) logger.terminal.writeLine('Builds in watch mode are not recorded.');
    });

    hooks.phaseStart.tap(PLUGIN_NAME, ({ operation }) => {
      phases.set(operation.metadata.phase.phaseName, { record: operation, tasks: [], saved: false });
    });

    // A phase's clean is done when its first task starts. Put the builds
    // back now, so that a build that is killed does not take them with it.
    // Do not look whether the file exists: another build can have started
    // after the clean, and made an empty one. Do it once, so that a file
    // that the user deletes stays deleted.
    hooks.taskStart.tap(PLUGIN_NAME, ({ operation }) => {
      const phase = phases.get(operation.metadata.task.parentPhase.phaseName);
      if (earlier.length === 0 || !phase || phase.saved) return;
      phase.saved = true;
      try {
        file.add(earlier);
      } catch {
        // the end of the build tries again, and reports it
        failed = true;
      }
    });

    hooks.taskFinish.tap(PLUGIN_NAME, ({ operation }) => {
      const { taskName, parentPhase } = operation.metadata.task;
      const { state } = operation;
      phases.get(parentPhase.phaseName)?.tasks.push({
        name: taskName,
        result: toResult(state?.status),
        durationMs: toMs(state?.stopwatch.duration ?? 0)
      });
    });

    // Heft calls this at the end of a build, also when it failed or was
    // cancelled, and at the end of each round of watch mode.
    hooks.recordMetrics.tapPromise(PLUGIN_NAME, async ({ metricData }) => {
      if (parameters.watch) {
        // One change in a file gives several rounds, most of them cancelled
        // or of a few milliseconds. They would push out the real builds.
        try {
          // also when a phase had a clean and no tasks
          const missing = failed || [...phases.values()].some(({ saved }) => !saved);
          if (earlier.length > 0 && missing) file.add(earlier);
        } catch (error) {
          // an exception would end watch mode
          logger.emitError(error as Error);
        }
        earlier = [];
        return;
      }

      const build = describe(metricData);
      try {
        file.add([...earlier, build]);
      } catch (error) {
        // Heft ignores a logged error at this point, so a good build needs
        // the exception to fail. After a failed build, an exception would
        // hide Heft's summary of what went wrong.
        if (build.result !== 'failure') throw error;
        logger.emitError(error as Error);
        return;
      }
      logger.terminal.writeLine(`Recorded this build in ${outputFile}: ${build.result}, ${build.durationMs / 1000} s`);
    });

    /**
     * Only what is named here gets into the file. Heft's data also has the
     * values of the command line and details of the computer.
     */
    function describe({ command, encounteredError, taskTotalExecutionMs }: IMetricsData): IBuildMetrics {
      const measured = [...phases].map(([name, { record, tasks }]) => ({
        name,
        result: phaseResult(record),
        durationMs: toMs(record.duration),
        tasks
      }));
      const aborted = measured.length === 0 || measured.some(({ result }) => result === 'aborted');
      return {
        startedAt: new Date(Date.now() - taskTotalExecutionMs).toISOString(),
        command,
        production: parameters.production,
        clean: parameters.clean,
        result: encounteredError ? 'failure' : aborted ? 'aborted' : 'success',
        durationMs: Math.round(taskTotalExecutionMs),
        node: process.versions.node,
        heft: heftPackageJson.version,
        phases: measured
      };
    }
  }
}
