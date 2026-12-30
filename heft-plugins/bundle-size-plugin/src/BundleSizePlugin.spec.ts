import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import * as path from 'node:path';
import type { HeftConfiguration, IHeftTaskSession } from '@rushstack/heft';
import type { IWebpackPluginAccessor } from '@rushstack/heft-webpack5-plugin';
import BundleSizePlugin, { type IBundleSizePluginOptions } from './BundleSizePlugin.js';
import { withFakeHeft, type IFakeHeft } from './fakeHeft.spec.util.js';

const load = createRequire(import.meta.url);
const WEBPACK_TASK = '@rushstack/heft-webpack5-plugin/webpack5-plugin';

interface IWebpackTask {
  accessor: IWebpackPluginAccessor;
  apply(session: IHeftTaskSession, configuration: HeftConfiguration, options?: object): void;
}

interface IProject {
  heft: IFakeHeft;
  /** The errors of the webpack task in the last build. */
  errors: string[];
  /** Runs Microsoft's own webpack task. */
  build(): Promise<void>;
  /** One round of the webpack task's watch mode. */
  watch(): Promise<void>;
  /** Waits until webpack has seen a change. */
  changed(): Promise<void>;
  read(file: string): string;
}

interface ISetup {
  options?: IBundleSizePluginOptions;
  production?: boolean;
  locales?: string[];
}

async function withWebpack(
  files: Record<string, string>,
  { options, production = true, locales }: ISetup,
  use: (project: IProject) => Promise<void>
): Promise<void> {
  const Webpack5Plugin = load('@rushstack/heft-webpack5-plugin/lib/Webpack5Plugin').default as new () => IWebpackTask;
  const task = new Webpack5Plugin();
  const parameters = { production, watch: false, getFlagParameter: () => ({ value: false }) };
  const hooks = new Map<string, (runOptions: object) => Promise<void>>();
  const hook = (name: string): object => ({
    tapPromise: (_name: string, callback: (runOptions: object) => Promise<void>) => hooks.set(name, callback)
  });
  const errors: string[] = [];
  const quiet = (): void => {};
  let seen = quiet;
  const session = {
    parameters,
    hooks: { run: hook('run'), runIncremental: hook('runIncremental') },
    logger: {
      emitError: (error: Error) => errors.push(error.message),
      emitWarning: quiet,
      terminal: { writeLine: quiet, writeVerboseLine: quiet, writeDebugLine: quiet }
    }
  } as unknown as IHeftTaskSession;
  const accessors = {
    get [WEBPACK_TASK](): object {
      return task.accessor;
    }
  };
  let compiler: { close(callback: () => void): void } | undefined;
  await withFakeHeft(
    new BundleSizePlugin(),
    options,
    files,
    async (heft) => {
      task.apply(session, {
        buildFolderPath: heft.root,
        rigPackageResolver: { resolvePackageAsync: async () => load.resolve('webpack') }
      } as unknown as HeftConfiguration);
      const call = async (name: string): Promise<void> => {
        errors.length = heft.lines.length = 0;
        await hooks.get(name)?.({ requestRun: () => seen() });
      };
      task.accessor.hooks.onConfigure.tap('test', (config) => {
        const first = [config].flat()[0];
        (first.plugins ??= []).push({ apply: (created) => void (compiler = created) });
      });
      try {
        await use({
          heft,
          errors,
          build: () => call('run'),
          watch: () => {
            parameters.watch = true;
            return call('runIncremental');
          },
          changed: () => new Promise((resolve) => (seen = resolve)),
          read: (file) => readFileSync(path.join(heft.root, file), 'utf-8')
        });
      } finally {
        if (parameters.watch) await new Promise<void>((resolve) => (compiler ? compiler.close(resolve) : resolve()));
      }
    },
    { accessors, production, locales }
  );
}

/** Names files as SPFx does. */
const CONFIG = `module.exports = ({ production }) => ({
  mode: 'none',
  context: __dirname,
  entry: { main: './src/main.js' },
  output: {
    path: __dirname + '/dist',
    filename: production ? '[name]_[contenthash].js' : '[name].js',
    chunkFilename: production ? 'chunk.[name]_[contenthash].js' : 'chunk.[name].js'
  }
});\n`;
const PROJECT = {
  'webpack.config.js': CONFIG,
  'src/main.js': "import(/* webpackChunkName: 'lazy' */ './lazy').then(console.log);\n",
  'src/lazy.js': "export const text = 'lazy';\n"
};

/** The size on disk of a bundle in dist. */
function sizeOf(root: string, start: string): number {
  const [file, ...others] = readdirSync(path.join(root, 'dist')).filter((name) => name.startsWith(start));
  expect(others).toEqual([]);
  return statSync(path.join(root, 'dist', file)).size;
}

describe('BundleSizePlugin', () => {
  it('reports the sizes of the files on disk, and passes with no options', async () => {
    await withWebpack(PROJECT, {}, async ({ heft, build, errors }) => {
      await build();
      expect(errors).toEqual([]);
      const [main, lazy] = [sizeOf(heft.root, 'main_'), sizeOf(heft.root, 'chunk.lazy_')];
      expect(heft.lines).toEqual([
        'Bundle sizes in bytes, production build:',
        `  main        ${main.toLocaleString('en-US')}`,
        `  chunk.lazy  ${String(lazy).padStart(main.toLocaleString('en-US').length)}`
      ]);
    });
  });

  it('passes at the limit, and fails one byte over it', async () => {
    let size = 0;
    await withWebpack(PROJECT, { options: { limits: { main: 1_000_000 } } }, async ({ heft, build, errors }) => {
      await build();
      expect(errors).toEqual([]);
      size = sizeOf(heft.root, 'main_');
    });
    await withWebpack(PROJECT, { options: { limits: { main: size } } }, async ({ build, errors }) => {
      await build();
      expect(errors).toEqual([]);
    });
    await withWebpack(PROJECT, { options: { limits: { main: size - 1 } } }, async ({ heft, build, errors }) => {
      await build();
      expect(errors).toEqual([expect.stringMatching(/^The bundle "main" has [\d,]+ bytes, which is 1 over its limit of [\d,]+\. .*"limits" option/)]);
      // The report is there too, and so are the files.
      expect(heft.lines[1]).toContain('limit');
      expect(existsSync(path.join(heft.root, 'dist'))).toBe(true);
    });
  });

  it('fails when a limit names a bundle that does not exist, and lists the bundles', async () => {
    await withWebpack(PROJECT, { options: { limits: { 'main.js': 5 } } }, async ({ build, errors }) => {
      await build();
      expect(errors).toEqual([expect.stringMatching(/"limits" option .*names "main\.js".*Its bundles are: chunk\.lazy, main\.$/)]);
    });
  });

  it('only mentions such a limit when the build has some of the locales', async () => {
    const options = { limits: { 'Strings_fr-fr': 5 }, baselineFile: 'sizes.json' };
    await withWebpack(PROJECT, { options, locales: ['en-us'] }, async ({ heft, build, errors }) => {
      await build();
      expect(errors).toEqual([]);
      expect(heft.lines).toContain('  Strings_fr-fr has a limit, and is not in this build with --locales');
      expect(heft.lines.at(-1)).toMatch(/^Did not save the baseline sizes\.json/);
      expect(existsSync(path.join(heft.root, 'sizes.json'))).toBe(false);
    });
  });

  it('saves a baseline once, and compares with it without changing it', async () => {
    let saved = '';
    const options = { baselineFile: 'config/sizes.json' };
    await withWebpack(PROJECT, { options }, async ({ heft, build, errors, read }) => {
      await build();
      expect(errors).toEqual([]);
      expect(heft.lines.at(-1)).toMatch(/^Saved the production sizes in config\/sizes\.json\. Commit/);
      saved = read('config/sizes.json');
      expect(JSON.parse(saved)).toEqual({
        production: { 'chunk.lazy': sizeOf(heft.root, 'chunk.lazy_'), main: sizeOf(heft.root, 'main_') }
      });
    });
    const larger = { ...PROJECT, 'src/lazy.js': "export const text = 'lazy and longer';\n", 'config/sizes.json': saved };
    await withWebpack(larger, { options }, async ({ heft, build, errors, read }) => {
      await build();
      expect(errors).toEqual([]);
      expect(heft.lines).toEqual([
        'Bundle sizes in bytes, production build:',
        expect.stringMatching(/^ {2}main .* no change$/),
        expect.stringMatching(/^ {2}chunk\.lazy .* \+11 \(\+\d+\.\d%\)$/)
      ]);
      expect(read('config/sizes.json')).toBe(saved);
    });
  });

  it('reports bundles that are new or gone since the baseline', async () => {
    const files = { ...PROJECT, 'sizes.json': '{ "production": { "main": 1, "old": 1234 } }' };
    await withWebpack(files, { options: { baselineFile: 'sizes.json' } }, async ({ heft, build }) => {
      await build();
      expect(heft.lines).toContainEqual(expect.stringMatching(/chunk\.lazy .* new$/));
      expect(heft.lines).toContain('  old is in the baseline with 1,234, and is no longer in the build');
    });
  });

  it('keeps the sizes of each kind of build apart', async () => {
    const files = { ...PROJECT, 'sizes.json': '{ "production": { "main": 1 } }' };
    const setup = { options: { baselineFile: 'sizes.json', runIn: 'all' as const }, production: false };
    await withWebpack(files, setup, async ({ heft, build, read }) => {
      await build();
      expect(JSON.parse(read('sizes.json'))).toEqual({
        production: { main: 1 },
        development: { 'chunk.lazy': sizeOf(heft.root, 'chunk.lazy'), main: sizeOf(heft.root, 'main') }
      });
    });
  });

  it.each([
    ['text that is not JSON', '<<<<<<< HEAD\n{}'],
    ['a list', '[]'],
    ['an unknown kind of build', '{ "main": 5 }'],
    ['a list of sizes', '{ "production": [5] }'],
    ['a size that is not a number', '{ "production": { "main": "5 KB" } }']
  ])('fails on a baseline with %s, and leaves it alone', async (_name, text) => {
    const files = { ...PROJECT, 'sizes.json': text };
    await withWebpack(files, { options: { baselineFile: 'sizes.json' } }, async ({ heft, build, errors, read }) => {
      await build();
      expect(errors).toEqual([expect.stringMatching(/^Could not read the baseline sizes\.json: .*"baselineFile" option/s)]);
      expect(heft.lines).toHaveLength(3);
      expect(read('sizes.json')).toBe(text);
    });
  });

  it('fails when it cannot write the baseline', async () => {
    const files = { ...PROJECT, blocked: 'a file' };
    await withWebpack(files, { options: { baselineFile: 'blocked/sizes.json' } }, async ({ build, errors }) => {
      await build();
      expect(errors).toEqual([expect.stringMatching(/^Could not (read|write) the baseline blocked\/sizes\.json: .*"baselineFile" option/)]);
    });
  });

  it('does not save the sizes of a build that fails', async () => {
    const options = { baselineFile: 'sizes.json', limits: { main: 1 } };
    await withWebpack(PROJECT, { options }, async ({ heft, build, errors }) => {
      await build();
      expect(errors).toHaveLength(1);
      expect(existsSync(path.join(heft.root, 'sizes.json'))).toBe(false);
    });
    const broken = { ...PROJECT, 'src/main.js': "import './missing';\n" };
    await withWebpack(broken, { options }, async ({ heft, build, errors }) => {
      await build();
      expect(errors).toEqual([expect.stringContaining('missing')]);
      expect(heft.lines).toEqual([]);
      expect(existsSync(path.join(heft.root, 'sizes.json'))).toBe(false);
    });
  });

  it.each([
    [undefined, true, true],
    [undefined, false, false],
    ['production', false, false],
    ['development', true, false],
    ['development', false, true],
    ['all', true, true],
    ['all', false, true]
  ] as const)('with runIn %s and production %s, runs: %s', async (runIn, production, runs) => {
    const options = { limits: { main: 1 }, ...(runIn && { runIn }) };
    await withWebpack(PROJECT, { options, production }, async ({ heft, build, errors }) => {
      await build();
      expect(errors).toHaveLength(runs ? 1 : 0);
      await heft.run();
      const kind = production ? 'production' : 'development';
      const line = `Skipped: this is a ${kind} build, and the "runIn" option is "${runIn ?? 'production'}".`;
      expect(heft.lines).toEqual(runs ? [] : [line]);
      // Watch mode runs it again, and says it once.
      await heft.run();
      expect(heft.lines).toEqual([]);
    });
  });

  it.each([true, false])('does nothing but say so with runIn none and production %s', async (production) => {
    const files = { ...PROJECT, 'sizes.json': 'damaged' };
    const options = { limits: { main: 1 }, baselineFile: 'sizes.json', runIn: 'none' as const };
    await withWebpack(files, { options, production }, async ({ heft, build, errors, read }) => {
      await build();
      expect(errors).toEqual([]);
      expect(heft.lines).toEqual([]);
      await heft.run();
      expect(heft.lines).toEqual(['Turned off: the "runIn" option is "none".']);
      expect(read('sizes.json')).toBe('damaged');
    });
  });

  it('checks the bundles of every config together', async () => {
    const files = {
      'src/index.js': '',
      'webpack.config.js': `module.exports = ['a', 'b'].map((name) => ({ name, mode: 'none', context: __dirname, entry: './src/index.js', output: { path: __dirname + '/dist', filename: name + '.js' } }));\n`
    };
    await withWebpack(files, { options: { limits: { a: 10_000, b: 1 } } }, async ({ heft, build, errors }) => {
      await build();
      expect(errors.length).toBeGreaterThan(0);
      for (const error of errors) expect(error).toContain('The bundle "b" has');
      expect(heft.lines).toHaveLength(3);
    });
  });

  it('checks once when configs share a list of plugins', async () => {
    const files = {
      'src/index.js': '',
      'webpack.config.js': `const plugins = [];\nmodule.exports = ['a', 'b'].map((name) => ({ name, plugins, mode: 'none', context: __dirname, entry: './src/index.js', output: { path: __dirname + '/dist', filename: name + '.js' } }));\n`
    };
    await withWebpack(files, { options: { limits: { a: 10_000, b: 10_000 } } }, async ({ heft, build, errors }) => {
      await build();
      expect(errors).toEqual([]);
      expect(heft.lines).toHaveLength(3);
    });
  });

  it('still checks when another plugin has added an error before it, in every round of watch mode', async () => {
    const other = `{ apply: (compiler) => compiler.hooks.done.tap('other', ({ compilation }) => compilation.errors.push(new Error('other error'))) }`;
    const files = { ...PROJECT, 'webpack.config.js': CONFIG.replace("mode: 'none',", `mode: 'none', plugins: [${other}],`) };
    const options = { limits: { 'chunk.lazy': 1 }, baselineFile: 'sizes.json', runIn: 'all' as const };
    await withWebpack(files, { options, production: false }, async ({ heft, watch, changed, errors }) => {
      await watch();
      expect(errors).toEqual(['other error', expect.stringContaining('The bundle "chunk.lazy" has')]);
      expect(heft.lines).toHaveLength(3);

      // Now webpack itself fails, and then recovers.
      for (const [text, count] of [['import "./missing";', 0], ['export const text = "longer than before";', 3]] as const) {
        const change = changed();
        heft.write('src/lazy.js', `${text}\n`);
        await change;
        await watch();
        expect(errors).toHaveLength(2);
        expect(heft.lines).toHaveLength(count);
        expect(errors.some((error) => error.includes('The bundle "chunk.lazy" has'))).toBe(count > 0);
      }
    });
  }, 60_000);

  it('does not save the baseline when another plugin has added an error', async () => {
    const other = `{ apply: (compiler) => compiler.hooks.done.tap('other', ({ compilation }) => compilation.errors.push(new Error('other error'))) }`;
    const files = { ...PROJECT, 'webpack.config.js': CONFIG.replace("mode: 'none',", `mode: 'none', plugins: [${other}],`) };
    await withWebpack(files, { options: { baselineFile: 'sizes.json' } }, async ({ heft, build, errors }) => {
      await build();
      expect(errors).toEqual(['other error']);
      expect(heft.lines.at(-1)).toBe('Did not save the baseline sizes.json, because this build has errors');
      expect(existsSync(path.join(heft.root, 'sizes.json'))).toBe(false);
    });
  });

  // The time limit is long, because a busy computer can take many seconds to
  // report a changed file. The rounds themselves are fast.
  it('checks again in watch mode when a file changes, and recovers', async () => {
    const options = { limits: { 'chunk.lazy': 1_000 }, runIn: 'all' as const };
    await withWebpack(PROJECT, { options, production: false }, async ({ heft, watch, changed, errors }) => {
      await watch();
      expect(errors).toEqual([]);
      expect(heft.lines).toHaveLength(3);

      const edit = async (text: string): Promise<void> => {
        const change = changed();
        heft.write('src/lazy.js', `export const text = '${text}';\n`);
        await change;
        await watch();
      };
      await edit('x'.repeat(2_000));
      expect(errors).toEqual([expect.stringContaining('The bundle "chunk.lazy" has')]);
      expect(heft.lines).toHaveLength(3);

      // Nothing changed: Heft lists the errors again, and there is no new report.
      await watch();
      expect(errors).toHaveLength(1);
      expect(heft.lines).toEqual([]);

      await edit('lazy');
      expect(errors).toEqual([]);
      expect(heft.lines).toHaveLength(3);

      // Same size, so there is nothing new to say.
      await edit('yzal');
      expect(errors).toEqual([]);
      expect(heft.lines).toEqual([]);
    });
  }, 60_000);

  it('does not check what heft start serves', async () => {
    const accessor = { parameters: { isServeMode: true }, hooks: {} };
    await withFakeHeft(
      new BundleSizePlugin(),
      { runIn: 'all' },
      {},
      async (heft) => {
        await heft.run();
        expect(heft.lines).toEqual([expect.stringMatching(/^Skipped: "heft start"/)]);
      },
      { accessors: { [WEBPACK_TASK]: accessor } }
    );
  });

  it('says once that there is no webpack task, and lets the build pass', async () => {
    await withFakeHeft(new BundleSizePlugin(), undefined, {}, async (heft) => {
      await heft.run();
      expect(heft.errors).toEqual([]);
      expect(heft.lines).toEqual([expect.stringContaining('no webpack task')]);
      await heft.run();
      expect(heft.lines).toEqual([]);
    });
  });
});
