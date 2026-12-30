import { existsSync, readFileSync, readdirSync, statSync, symlinkSync } from 'node:fs';
import { createRequire } from 'node:module';
import * as path from 'node:path';
import type { HeftConfiguration, IHeftTaskSession } from '@rushstack/heft';
import type { IWebpackPluginAccessor } from '@rushstack/heft-webpack5-plugin';
import type { Compilation, Compiler } from 'webpack';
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
  /** Changes a file, and runs rounds until webpack has compiled the new text. `lines` has the lines of all of them. */
  edit(file: string, text: string): Promise<void>;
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
  // News about a change can come when no test waits for it, so remember it.
  let asked = false;
  let seen = quiet;
  const ask = (): void => {
    asked = true;
    seen();
  };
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
  const compilers = new Map<Compiler, Compilation | undefined>();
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
        await hooks.get(name)?.({ requestRun: ask });
      };
      task.accessor.hooks.onConfigure.tap('test', (config) => {
        for (const one of [config].flat()) {
          one.plugins = [...(one.plugins ?? []), {
            apply: (compiler: Compiler) => {
              compilers.set(compiler, undefined);
              compiler.hooks.done.tap('test', ({ compilation }) => void compilers.set(compiler, compilation));
            }
          }];
        }
      });
      const watch = (): Promise<void> => {
        parameters.watch = true;
        asked = false;
        return call('runIncremental');
      };
      /** Whether every compiler that uses the file has this text. */
      const isCompiled = (file: string, text: string): boolean =>
        [...compilers.values()]
          .flatMap((compilation) => [...(compilation?.modules ?? [])])
          .filter((module) => module.nameForCondition()?.endsWith(`/${file}`))
          .every((module) => module.originalSource()?.source() === text);
      try {
        await use({
          heft,
          errors,
          build: () => call('run'),
          watch,
          edit: async (file, text) => {
            const lines: string[] = [];
            do {
              // The watcher can miss a change on a busy computer, so write it
              // again. A round that never ends still fails the test.
              while (!asked) {
                heft.write(file, text);
                await new Promise<void>((resolve) => {
                  const again = setTimeout(resolve, 2_000);
                  seen = () => {
                    clearTimeout(again);
                    resolve();
                  };
                });
              }
              await watch();
              lines.push(...heft.lines);
            } while (!isCompiled(file, text));
            heft.lines.splice(0, Infinity, ...lines);
          },
          read: (file) => readFileSync(path.join(heft.root, file), 'utf-8')
        });
      } finally {
        if (parameters.watch) await Promise.all([...compilers.keys()].map((one) => new Promise<void>((resolve) => one.close(() => resolve()))));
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
    await withWebpack(PROJECT, { options: { baselineFile: 'blocked/sizes.json' } }, async ({ heft, build, errors }) => {
      // Reading finds no file here, and the folder cannot be created.
      symlinkSync(path.join(heft.root, 'nowhere/folder'), path.join(heft.root, 'blocked'), 'dir');
      await build();
      expect(errors).toEqual([
        expect.stringMatching(/^Could not write the baseline blocked\/sizes\.json: .*Set the "baselineFile" option .* to a file that the build can write to\.$/)
      ]);
      expect(heft.lines).toHaveLength(3);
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

  it('says so when two files have the same name, and counts both', async () => {
    const files = {
      'src/index.js': '',
      'webpack.config.js': `module.exports = ['a', 'b'].map((folder) => ({ mode: 'none', context: __dirname, entry: './src/index.js', output: { path: __dirname + '/dist/' + folder, filename: 'same.js' } }));\n`
    };
    await withWebpack(files, {}, async ({ build, errors, heft }) => {
      await build();
      expect(errors).toEqual([]);
      expect(heft.lines).toHaveLength(3);
      expect(heft.lines[2]).toBe('  same is the name of 2 files, and has the size of all of them: same.js, same.js');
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
    await withWebpack(files, { options, production: false }, async ({ heft, watch, edit, errors }) => {
      await watch();
      expect(errors).toEqual(['other error', expect.stringContaining('The bundle "chunk.lazy" has')]);
      expect(heft.lines).toHaveLength(3);

      // Now webpack itself fails, and then recovers.
      for (const [text, count] of [['import "./missing";', 0], ['export const text = "longer than before";', 3]] as const) {
        await edit('src/lazy.js', `${text}\n`);
        expect(errors).toHaveLength(2);
        expect(heft.lines).toHaveLength(count);
        expect(errors.some((error) => error.includes('The bundle "chunk.lazy" has'))).toBe(count > 0);
      }
    });
  });

  it('checks files that webpack wrote although it has an error about their size', async () => {
    const files = {
      ...PROJECT,
      'webpack.config.js': CONFIG.replace("mode: 'none',", "mode: 'none', performance: { hints: 'error', maxAssetSize: 1, maxEntrypointSize: 1e9 },")
    };
    const options = { limits: { main: 1 }, baselineFile: 'sizes.json' };
    await withWebpack(files, { options }, async ({ heft, build, errors }) => {
      await build();
      expect(errors).toContainEqual(expect.stringContaining('asset size limit'));
      expect(errors).toContainEqual(expect.stringContaining('The bundle "main" has'));
      expect(heft.lines).toHaveLength(3);
    });
    await withWebpack(files, { options: { baselineFile: 'sizes.json' } }, async ({ heft, build }) => {
      await build();
      expect(heft.lines).toHaveLength(4);
      expect(heft.lines[3]).toBe('Did not save the baseline sizes.json, because this build has errors');
      expect(existsSync(path.join(heft.root, 'sizes.json'))).toBe(false);
    });
  });

  it('checks again in watch mode when there are several configs', async () => {
    const files = {
      'src/shared.js': "export const text = 'shared';\n",
      'src/a.js': `import { text } from './shared';\nconsole.log(text, '${'x'.repeat(5_000)}');\n`,
      'src/b.js': "import { text } from './shared';\nconsole.log(text);\n",
      'webpack.config.js': `module.exports = ['a', 'b'].map((name) => ({ name, mode: 'none', context: __dirname, entry: './src/' + name + '.js', output: { path: __dirname + '/dist', filename: name + '.js' } }));\n`
    };
    const options = { limits: { a: 5_000, b: 50_000 }, runIn: 'all' as const };
    await withWebpack(files, { options, production: false }, async ({ heft, watch, edit, errors }) => {
      await watch();
      expect(new Set(errors)).toEqual(new Set([expect.stringContaining('The bundle "a" has')]));
      expect(errors.length).toBeGreaterThan(0);
      expect(heft.lines).toHaveLength(3);

      await edit('src/a.js', "import { text } from './shared';\nconsole.log(text);\n");
      expect(errors).toEqual([]);
      expect(heft.lines).toHaveLength(3);

      // Both compile. The watcher decides whether that takes one round or two.
      await edit('src/shared.js', "export const text = 'shared, and longer';\n");
      expect(errors).toEqual([]);
      const { size } = statSync(path.join(heft.root, 'dist/b.js'));
      expect(heft.lines.slice(-3)).toContainEqual(expect.stringMatching(new RegExp(`^ {2}b +${size.toLocaleString('en-US')} `)));
    });
  });

  it('waits for every config that compiles, and forgets its error on the old result of the others', async () => {
    // Stand-ins for webpack's compilers, because a real watcher does not
    // always leave the second config alone.
    interface IFakeConfig { plugins?: { apply(compiler: object): void }[] }
    let configure: ((configs: IFakeConfig[]) => void) | undefined;
    const accessor = {
      parameters: { isServeMode: false },
      hooks: { onConfigure: { tap: (_name: string, callback: typeof configure) => (configure = callback) } }
    };
    const setup = { production: true, accessors: { [WEBPACK_TASK]: accessor } };
    await withFakeHeft(new BundleSizePlugin(), { limits: { a: 5 } }, {}, async (heft) => {
      const configs: IFakeConfig[] = [{}, {}];
      configure?.(configs);
      const start = configs.map(({ plugins = [] }, index) => {
        const taps: Record<string, (value: object) => void> = {};
        const hook = (name: string): object => ({ tap: (_tap: unknown, callback: (value: object) => void) => (taps[name] = callback) });
        plugins[0].apply({ hooks: { compile: hook('compile'), afterEmit: hook('afterEmit'), done: hook('done') } });
        return (size: number) => {
          const compilation = {
            errors: [] as Error[],
            getAssets: () => [{ name: `${'ab'[index]}.js`, info: {}, source: { size: () => size } }],
            getStats: () => ({ hasErrors: () => compilation.errors.length > 0 })
          };
          taps.compile({});
          return () => {
            taps.afterEmit(compilation);
            taps.done({ compilation });
            return compilation;
          };
        };
      });
      const [a, b] = start;
      const [endA, endB] = [a(6), b(1)];
      expect(endA().errors).toEqual([]);
      expect(heft.lines).toEqual([]);
      const old = endB();
      expect(heft.lines).toHaveLength(3);
      expect(old.errors).toEqual([expect.objectContaining({ message: expect.stringContaining('The bundle "a" has') })]);
      expect(a(5)().errors).toEqual([]);
      expect(old.errors).toEqual([]);
      expect(heft.lines).toHaveLength(6);

      // In a round where both compile, the first to end must not check with the old result of the other.
      const [againA, againB] = [a(4), b(2)];
      againA();
      expect(heft.lines).toHaveLength(6);
      againB();
      expect(heft.lines).toHaveLength(9);
    }, setup);
  });

  describe('when webpack does not finish, and the webpack task does not report it', () => {
    /** A project with a plugin that runs `code` in a compilation of its own: `inner`, or one inside that. */
    const withChild = (code: string, depth = 1): Record<string, string> => {
      const plugin = `{ apply: (compiler) => compiler.hooks.make.tapAsync('parent', (compilation, done) => {
        const child = (outer, depth, end) => {
          const compiler = outer.createChildCompiler('child' + depth, {});
          if (depth > 1) compiler.hooks.make.tapAsync('child', (inner, next) => child(inner, depth - 1, next));
          else compiler.hooks.thisCompilation.tap('child', (inner) => { ${code} });
          compiler.runAsChild(() => end());
        };
        child(compilation, ${depth}, done);
      }) }`;
      return { ...PROJECT, 'webpack.config.js': CONFIG.replace("mode: 'none',", `mode: 'none', plugins: [${plugin}],`) };
    };
    const FAILS = "inner.errors.push(new Error('child error'));";

    it.each([true, false])('fails with limits, names them and the error, and saves nothing, with production %s', async (production) => {
      const options = { limits: { main: 1_000_000 }, baselineFile: 'sizes.json', runIn: 'all' as const };
      await withWebpack(withChild(FAILS), { options, production }, async ({ heft, build, errors }) => {
        await build();
        expect(errors).toEqual([
          expect.stringMatching(/^Did not check the bundle sizes, so the "limits" option in config\/heft\.json has no effect.*Heft does not report.*: child error$/)
        ]);
        expect(heft.lines).toEqual([]);
        expect(existsSync(path.join(heft.root, 'sizes.json'))).toBe(false);
      });
    });

    it.each([undefined, {}])('passes and says so when limits is %s', async (limits) => {
      const options = { baselineFile: 'sizes.json', ...(limits && { limits }) };
      await withWebpack(withChild(FAILS), { options }, async ({ heft, build, errors }) => {
        await build();
        expect(errors).toEqual([]);
        expect(heft.lines).toEqual([expect.stringMatching(/^Did not check the bundle sizes: .*Heft does not report.*: child error$/)]);
        expect(existsSync(path.join(heft.root, 'sizes.json'))).toBe(false);
      });
    });

    it('finds the error of a compilation inside a child', async () => {
      await withWebpack(withChild(FAILS, 3), {}, async ({ heft, build }) => {
        await build();
        expect(heft.lines).toEqual([expect.stringMatching(/: child error$/)]);
      });
    });

    it('has a general text when webpack wrote no files and has no error', async () => {
      const plugin = "{ apply: (compiler) => compiler.hooks.shouldEmit.tap('other', () => false) }";
      const files = { ...PROJECT, 'webpack.config.js': CONFIG.replace("mode: 'none',", `mode: 'none', plugins: [${plugin}],`) };
      await withWebpack(files, {}, async ({ heft, build, errors }) => {
        await build();
        expect(errors).toEqual([]);
        expect(heft.lines).toEqual(['Did not check the bundle sizes: webpack did not write the files, and gives no error']);
      });
    });

    it('fails and recovers in watch mode', async () => {
      const files = withChild(`if (require('node:fs').readFileSync(__dirname + '/src/lazy.js', 'utf8').includes('bad')) ${FAILS}`);
      const options = { limits: { main: 1_000_000 }, baselineFile: 'sizes.json', runIn: 'all' as const };
      await withWebpack(files, { options, production: false }, async ({ heft, watch, edit, errors, read }) => {
        await watch();
        expect(errors).toEqual([]);
        const saved = read('sizes.json');
        await edit('src/lazy.js', "export const text = 'bad';\n");
        expect(errors).toEqual([expect.stringMatching(/"limits" option.*: child error$/)]);
        await edit('src/lazy.js', "export const text = 'good again';\n");
        expect(errors).toEqual([]);
        expect(heft.lines[0]).toMatch(/^Bundle sizes in bytes/);
        expect(read('sizes.json')).toBe(saved);
      });
    });
  });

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

  it('checks again in watch mode when a file changes, and recovers', async () => {
    const options = { limits: { 'chunk.lazy': 1_000 }, runIn: 'all' as const };
    await withWebpack(PROJECT, { options, production: false }, async ({ heft, watch, edit, errors }) => {
      await watch();
      expect(errors).toEqual([]);
      expect(heft.lines).toHaveLength(3);

      const editLazy = (text: string): Promise<void> => edit('src/lazy.js', `export const text = '${text}';\n`);
      await editLazy('x'.repeat(2_000));
      expect(errors).toEqual([expect.stringContaining('The bundle "chunk.lazy" has')]);
      expect(heft.lines).toHaveLength(3);

      // Nothing changed: Heft lists the errors again, and there is no new report.
      await watch();
      expect(errors).toHaveLength(1);
      expect(heft.lines).toEqual([]);

      await editLazy('lazy');
      expect(errors).toEqual([]);
      expect(heft.lines).toHaveLength(3);

      // Same size, so there is nothing new to say.
      await editLazy('yzal');
      expect(errors).toEqual([]);
      expect(heft.lines).toEqual([]);
    });
  });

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
