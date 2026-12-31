import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import type { HeftConfiguration, IGlobOptions, IHeftTaskPlugin, IHeftTaskSession, IWatchedFileState } from '@rushstack/heft';
import fastGlob from 'fast-glob';

// A stand-in for Heft that runs a plugin on real files. The `jest` global
// does not exist when Jest runs in ESM mode, so there is no jest.fn().

export interface IFakeHeft {
  /** The temporary project folder. */
  root: string;
  errors: string[];
  warnings: string[];
  lines: string[];
  write(file: string, text: string): void;
  remove(file: string): void;
  /** Runs after files are found and before the plugin gets them. */
  afterGlob?: () => void;
  /** One normal build. */
  run(): Promise<void>;
  /** One round of watch mode. Call it again after changing a file. */
  runIncremental(): Promise<void>;
}

export interface IFakeHeftSetup {
  production?: boolean;
  watch?: boolean;
  /** The flags of the plugin that are on, such as `--deploy`. */
  flags?: string[];
  /**
   * What `requestAccessToPluginByName` gives the plugin, by package and
   * plugin name: `{ '@rushstack/heft-webpack5-plugin/webpack5-plugin': … }`.
   * Heft never calls back for a plugin that the project does not use.
   */
  accessors?: Record<string, object>;
}

/** Applies `plugin` to a new project that holds `files`, then calls `use`. */
export async function withFakeHeft<TOptions extends object>(
  plugin: IHeftTaskPlugin<TOptions>,
  options: TOptions | undefined,
  files: Record<string, string>,
  use: (heft: IFakeHeft) => Promise<void>,
  { production = false, watch: isWatch = false, flags = [], accessors = {} }: IFakeHeftSetup = {}
): Promise<void> {
  const root = mkdtempSync(path.join(tmpdir(), 'fake-heft-'));
  const hooks = new Map<string, (runOptions: unknown) => Promise<void>>();
  const hook = (name: string): object => ({
    tapPromise: (_options: unknown, callback: (runOptions: unknown) => Promise<void>) => hooks.set(name, callback)
  });

  // Heft finds files with fast-glob too, and looks in the current folder
  // when a plugin forgets `cwd`.
  const find = (patterns: string | string[], globOptions: IGlobOptions = {}): Promise<string[]> =>
    fastGlob(patterns, { ...globOptions });
  const seen = new Map<string, string>();
  const watch = async (patterns: string | string[], globOptions: IGlobOptions = {}): Promise<Map<string, IWatchedFileState>> => {
    if (!globOptions.cwd) throw new Error('"cwd" must be set in the options passed to "watchGlobAsync"');
    const states = new Map<string, IWatchedFileState>();
    for (const file of await find(patterns, { ...globOptions, absolute: true })) {
      const text = readFileSync(file, 'utf-8');
      states.set(file, { changed: seen.get(file) !== text });
      seen.set(file, text);
    }
    heft.afterGlob?.();
    return states;
  };

  const heft: IFakeHeft = {
    root,
    errors: [],
    warnings: [],
    lines: [],
    write: (file, text) => {
      mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
      writeFileSync(path.join(root, file), text);
    },
    remove: (file) => rmSync(path.join(root, file)),
    run: () => call('run', { globAsync: find }),
    runIncremental: async () => {
      try {
        await call('runIncremental', { globAsync: find, watchGlobAsync: watch });
      } catch (error) {
        // Heft reports the error, and keeps watching.
        heft.errors.push(error instanceof Error ? error.message : String(error));
      }
    }
  };
  const call = async (name: string, runOptions: object): Promise<void> => {
    heft.errors.length = heft.warnings.length = heft.lines.length = 0;
    const callback = hooks.get(name);
    if (!callback) throw new Error(`The plugin does not use the ${name} hook`);
    await callback(runOptions);
  };

  const requests: (() => void)[] = [];
  const line = (text: string): void => void heft.lines.push(text);
  const session = {
    parameters: {
      verbose: false,
      production,
      watch: isWatch,
      getFlagParameter: (name: string) => ({ value: flags.includes(name) })
    },
    hooks: { run: hook('run'), runIncremental: hook('runIncremental') },
    requestAccessToPluginByName: (packageName: string, pluginName: string, callback: (accessor: object) => void) => {
      const accessor = accessors[`${packageName}/${pluginName}`];
      if (accessor) requests.push(() => callback(accessor));
    },
    logger: {
      emitError: (error: Error) => heft.errors.push(error.message),
      emitWarning: (warning: Error) => heft.warnings.push(warning.message),
      terminal: { writeLine: line, writeVerboseLine: () => {}, writeWarningLine: line, writeErrorLine: line }
    }
  } as unknown as IHeftTaskSession;

  try {
    for (const [file, text] of Object.entries(files)) heft.write(file, text);
    // Heft's own version also reads comments and "extends".
    const tryLoadProjectConfigurationFileAsync = async (spec: { projectRelativeFilePath: string }): Promise<unknown> => {
      const file = path.join(root, spec.projectRelativeFilePath);
      return existsSync(file) ? JSON.parse(readFileSync(file, 'utf-8')) : undefined;
    };
    const configuration = { buildFolderPath: root, tryLoadProjectConfigurationFileAsync };
    plugin.apply(session, configuration as unknown as HeftConfiguration, options);
    // Heft applies every plugin first, and then gives access.
    for (const request of requests) request();
    await use(heft);
  } finally {
    rmSync(root, { recursive: true });
  }
}
