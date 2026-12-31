import { randomUUID } from 'node:crypto';
import { mkdirSync, readdirSync, readFileSync, renameSync, rmdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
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

/** The calls that Windows can refuse for a moment. A test can replace them. */
export interface IFileSystem {
  mkdirSync(folder: string): void;
  renameSync(from: string, to: string): void;
}

const WAIT_MS: number = 5000;
const RETRY_MS: number = 20;
// Windows gives these while a virus scanner or an editor has a file open,
// and for a folder that is being removed.
const BUSY_CODES: unknown[] = ['EPERM', 'EACCES', 'EBUSY'];

function sleep(ms: number): void {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

function codeOf(error: unknown): unknown {
  return (error as NodeJS.ErrnoException | undefined)?.code;
}

/** Tries again for a while when a file or folder is busy. */
function retryBusy(call: () => void): void {
  const end = Date.now() + WAIT_MS;
  for (;;) {
    try {
      return call();
    } catch (error) {
      if (!BUSY_CODES.includes(codeOf(error)) || Date.now() >= end) throw error;
      sleep(RETRY_MS);
    }
  }
}

/** Tells a folder from a later one with the same path. */
function identify(folder: string): string | undefined {
  try {
    const { ino, mtimeMs } = statSync(folder);
    return `${ino} ${mtimeMs}`;
  } catch {
    return undefined;
  }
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
  private readonly _system: IFileSystem;

  /** @param name - the path as the user wrote it, for messages */
  public constructor(filePath: string, name: string, history: number, system: IFileSystem = { mkdirSync, renameSync }) {
    this._path = filePath;
    this._name = name;
    this._history = history;
    this._system = system;
  }

  /**
   * Adds builds to the ones in the file, and returns what is in it now.
   * A build that is already there is not added again.
   */
  public add(builds: IBuildMetrics[]): IBuildMetrics[] {
    // Two containers can have the same process id, so add something random.
    const temporary = `${this._path}.${process.pid}-${randomUUID()}.tmp`;
    try {
      mkdirSync(path.dirname(this._path), { recursive: true });
      // This fails at once in a folder that is read-only. After it, the
      // same error means that something is busy, and is worth a wait.
      writeFileSync(temporary, '');
      return this._locked(() => {
        const unique = new Map([...this._read(), ...builds].map((build) => [JSON.stringify(build), build]));
        const kept = [...unique.values()]
          .sort((a, b) => (a.startedAt < b.startedAt ? -1 : a.startedAt > b.startedAt ? 1 : 0))
          .slice(-this._history);
        const content: IBuildMetricsFile = { version: FORMAT_VERSION, builds: kept };
        // A rename replaces the file at once, so that nobody reads half
        // a file, also when this process is stopped here.
        writeFileSync(temporary, `${JSON.stringify(content, null, 2)}\n`);
        retryBusy(() => this._system.renameSync(temporary, this._path));
        return kept;
      });
    } catch (error) {
      if (codeOf(error) === undefined) throw error;
      throw new Error(
        `Could not write ${this._name}: ${(error as Error).message}. ` +
          `Set the "outputFile" option in config/heft.json to a file that the build can write.`
      );
    } finally {
      try {
        rmSync(temporary, { force: true });
      } catch {
        // the error that matters is the one from above
      }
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

  /** Lets one build at a time change the file. An empty folder is the lock. */
  private _locked<T>(change: () => T): T {
    const lock = `${this._path}.lock`;
    let seen: string | undefined;
    let since = Date.now();
    while (!this._create(lock)) {
      const current = identify(lock);
      if (current === undefined || current !== seen) {
        // The first look at this lock, or the last one is gone.
        this._checkLock(lock);
        seen = current;
        since = Date.now();
      } else if (Date.now() - since >= WAIT_MS) {
        // A change takes milliseconds, so this lock is from a build that
        // was stopped in the middle of one.
        this._removeStale(lock, current);
        since = Date.now();
      }
      sleep(RETRY_MS);
    }
    const own = identify(lock);
    try {
      return change();
    } finally {
      try {
        if (identify(lock) === own) this._remove(lock);
      } catch {
        // The file is written. The next build removes this lock.
      }
    }
  }

  /** Returns false when the folder exists. */
  private _create(folder: string): boolean {
    try {
      retryBusy(() => this._system.mkdirSync(folder));
      return true;
    } catch (error) {
      if (codeOf(error) === 'EEXIST') return false;
      throw error;
    }
  }

  private _remove(folder: string): void {
    try {
      retryBusy(() => rmdirSync(folder));
    } catch (error) {
      if (codeOf(error) !== 'ENOENT') throw error;
    }
  }

  /**
   * Several builds can find the same old lock. Without a second lock, a
   * slow one would remove the new lock of the build that was faster. The
   * one that gets the second lock looks again before it removes anything,
   * and then competes for the lock like the others.
   */
  private _removeStale(lock: string, stale: string): void {
    const guard = `${lock}.old`;
    if (!this._create(guard)) {
      // Another build is at it, which takes milliseconds.
      const seen = identify(guard);
      const end = Date.now() + WAIT_MS;
      while (seen !== undefined && identify(guard) === seen) {
        if (Date.now() >= end) throw this._inTheWay(guard);
        sleep(RETRY_MS);
      }
      return;
    }
    try {
      if (identify(lock) === stale) this._remove(lock);
    } finally {
      this._remove(guard);
    }
  }

  /** Throws when the lock is something that this plugin did not make. */
  private _checkLock(lock: string): void {
    let content: string[];
    try {
      content = readdirSync(lock);
    } catch (error) {
      // It can be gone by now.
      if (codeOf(error) !== 'ENOTDIR') return;
      throw this._inTheWay(lock);
    }
    if (content.length > 0) throw this._inTheWay(lock);
  }

  private _inTheWay(blocker: string): Error {
    const name = this._name + blocker.slice(this._path.length);
    return new Error(`${name} is in the way: the plugin needs this name while it writes ${this._name}. Delete it.`);
  }
}
