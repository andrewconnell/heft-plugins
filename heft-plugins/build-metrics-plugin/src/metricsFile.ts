import { mkdirSync, readFileSync, renameSync, rmdirSync, writeFileSync } from 'node:fs';
import * as path from 'node:path';

/** Raise it when a script that reads the file would break. */
export const FORMAT_VERSION: number = 1;

export type Result = 'success' | 'failure' | 'aborted' | 'skipped';

export interface IStepMetrics {
  name: string;
  result: Result;
  durationMs: number;
}

export interface IPhaseMetrics extends IStepMetrics {
  /** The tasks that ran, in the order in which they finished. */
  tasks: IStepMetrics[];
}

export interface IBuildMetrics {
  /** ISO 8601, in UTC. */
  startedAt: string;
  command: string;
  production: boolean;
  clean: boolean;
  result: Result;
  durationMs: number;
  node: string;
  heft: string;
  phases: IPhaseMetrics[];
}

export interface IBuildMetricsFile {
  version: number;
  /** The newest build is the last one. */
  builds: IBuildMetrics[];
}

const LOCK_WAIT_MS: number = 5000;
const LOCK_RETRY_MS: number = 20;

function sleep(ms: number): void {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

function codeOf(error: unknown): unknown {
  return (error as NodeJS.ErrnoException | undefined)?.code;
}

/** Returns the builds in a file, or what is wrong with it. */
function parse(text: string): IBuildMetrics[] | string {
  let content: Partial<IBuildMetricsFile> | null;
  try {
    content = JSON.parse(text);
  } catch {
    return 'it is not valid JSON';
  }
  const { version, builds } = content ?? {};
  if (typeof version === 'number' && version > FORMAT_VERSION) {
    return `it has format version ${version}, and this version of the plugin supports ${FORMAT_VERSION}`;
  }
  if (
    version !== FORMAT_VERSION ||
    !Array.isArray(builds) ||
    !builds.every((build: Partial<IBuildMetrics> | null) => typeof build?.startedAt === 'string')
  ) {
    return 'it has other content';
  }
  return builds;
}

export class MetricsFile {
  private readonly _path: string;
  private readonly _name: string;
  private readonly _history: number;

  /** @param name - the path as the user wrote it, for messages */
  public constructor(filePath: string, name: string, history: number) {
    this._path = filePath;
    this._name = name;
    this._history = history;
  }

  /**
   * Adds builds to the ones in the file, and returns what is in it now.
   * A build that is already there is not added again.
   */
  public add(builds: IBuildMetrics[]): IBuildMetrics[] {
    try {
      mkdirSync(path.dirname(this._path), { recursive: true });
      return this._locked(() => {
        const unique = new Map([...this._read(), ...builds].map((build) => [JSON.stringify(build), build]));
        const kept = [...unique.values()]
          .sort((a, b) => (a.startedAt < b.startedAt ? -1 : a.startedAt > b.startedAt ? 1 : 0))
          .slice(-this._history);
        const content: IBuildMetricsFile = { version: FORMAT_VERSION, builds: kept };
        // A rename replaces the file at once, so that nobody reads half
        // a file, also when this process is stopped here.
        const temporary = `${this._path}.tmp`;
        writeFileSync(temporary, `${JSON.stringify(content, null, 2)}\n`);
        renameSync(temporary, this._path);
        return kept;
      });
    } catch (error) {
      if (codeOf(error) === undefined) throw error;
      throw new Error(
        `Could not write ${this._name}: ${(error as Error).message}. ` +
          `Set the "outputFile" option in config/heft.json to a file that the build can write.`
      );
    }
  }

  private _read(): IBuildMetrics[] {
    let text: string;
    try {
      text = readFileSync(this._path, 'utf-8');
    } catch (error) {
      if (codeOf(error) === 'ENOENT') return [];
      throw error;
    }
    const builds = parse(text);
    if (typeof builds === 'string') {
      // It can be somebody's own file, so never replace it.
      throw new Error(
        `${this._name} is not a file that this plugin can add to: ${builds}. ` +
          `Delete it, or set the "outputFile" option in config/heft.json to another file.`
      );
    }
    return builds;
  }

  /** Lets one build at a time change the file. A folder is the lock. */
  private _locked<T>(change: () => T): T {
    const lock = `${this._path}.lock`;
    for (let waited = 0; ; waited += LOCK_RETRY_MS) {
      try {
        mkdirSync(lock);
        break;
      } catch (error) {
        if (codeOf(error) !== 'EEXIST') throw error;
        // A change takes milliseconds, so this lock is from a build that
        // was stopped in the middle of one. Use it.
        if (waited >= LOCK_WAIT_MS) break;
        sleep(LOCK_RETRY_MS);
      }
    }
    try {
      return change();
    } finally {
      try {
        rmdirSync(lock);
      } catch {
        // another build that waited too long removed it
      }
    }
  }
}
