import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import { runInNewContext } from 'node:vm';
import type { HeftConfiguration, IHeftTaskSession } from '@rushstack/heft';
import type { IWebpackPluginAccessor } from '@rushstack/heft-webpack5-plugin';
import type { IPathAliasesPluginOptions } from './aliases.js';
import { withFakeHeft, type IFakeHeft } from './fakeHeft.spec.util.js';
import PathAliasesPlugin from './PathAliasesPlugin.js';

const load = createRequire(import.meta.url);

interface IWebpackTask {
  accessor: IWebpackPluginAccessor;
  apply(session: IHeftTaskSession, configuration: HeftConfiguration, options?: object): void;
}

interface IProject {
  heft: IFakeHeft;
  accessor: IWebpackPluginAccessor;
  /** What webpack reported. */
  problems: string[];
  /** Runs the real webpack task on the project's webpack.config.js. */
  build(): Promise<void>;
  /** Runs the bundle, and returns what it puts in `result`. */
  result(file?: string): unknown;
}

const configuration = {
  rigPackageResolver: { resolvePackageAsync: async () => path.dirname(load.resolve('typescript/package.json')) }
} as unknown as Partial<HeftConfiguration>;

// with the extensions of SPFx
const CONFIG = `module.exports = ({ production }) => ({
  mode: production ? 'production' : 'development',
  devtool: false,
  context: __dirname,
  entry: './lib/main.js',
  output: { path: __dirname + '/dist', publicPath: '/' },
  resolve: { alias: {}, modules: ['node_modules'], extensions: ['.wasm', '.mjs', '.js', '.json', '.css', '.jsx'] },
  module: { rules: [{ test: /\\.png$/, type: 'asset/inline' }, { test: /\\.css$/, type: 'asset/source' }] }
});\n`;

const tsconfig = (paths: object, more: object = {}): string => JSON.stringify({ compilerOptions: { baseUrl: './src', paths, ...more } });

/** A project after the TypeScript task, with Microsoft's own webpack task and this plugin. */
async function withProject(
  files: Record<string, string>,
  use: (project: IProject) => Promise<void>,
  { options, production = false }: { options?: IPathAliasesPluginOptions; production?: boolean } = {}
): Promise<void> {
  const Webpack5Plugin = load('@rushstack/heft-webpack5-plugin/lib/Webpack5Plugin').default as new () => IWebpackTask;
  const task = new Webpack5Plugin();
  let run: (() => Promise<void>) | undefined;
  const problems: string[] = [];
  const quiet = (): void => {};
  const problem = (error: Error): void => void problems.push(error.message);
  const session = {
    parameters: { production, watch: false, getFlagParameter: () => ({ value: false }) },
    hooks: {
      run: { tapPromise: (_name: string, callback: () => Promise<void>) => (run = callback) },
      runIncremental: { tapPromise: quiet }
    },
    logger: {
      emitError: problem,
      emitWarning: problem,
      terminal: { writeLine: quiet, writeVerboseLine: quiet, writeDebugLine: quiet }
    }
  } as unknown as IHeftTaskSession;
  const accessors = {
    get '@rushstack/heft-webpack5-plugin/webpack5-plugin'(): object {
      return task.accessor;
    }
  };
  await withFakeHeft(
    new PathAliasesPlugin(),
    options,
    { 'webpack.config.js': CONFIG, 'src/store/Store.ts': '', 'lib/store/Store.js': "export const store = 'the store';", ...files },
    async (heft) => {
      task.apply(session, {
        buildFolderPath: heft.root,
        rigPackageResolver: { resolvePackageAsync: async () => load.resolve('webpack') }
      } as unknown as HeftConfiguration);
      await use({
        heft,
        accessor: task.accessor,
        problems,
        build: async () => run?.(),
        result: (file = 'main.js') => {
          const result: { value?: unknown } = {};
          runInNewContext(readFileSync(path.join(heft.root, 'dist', file), 'utf-8'), { result });
          // Objects of another context are not equal to those of this one.
          return JSON.parse(JSON.stringify(result.value));
        }
      });
    },
    { accessors, production, configuration }
  );
}

const STORE = { 'tsconfig.json': tsconfig({ '@Store/*': ['./store/*'] }), 'lib/main.js': "import { store } from '@Store/Store'; result.value = store;" };

describe('PathAliasesPlugin', () => {
  it.each([false, true])('bundles the compiled file of an alias, production: %s', async (production) => {
    await withProject(STORE, async ({ heft, build, result, problems }) => {
      await build();
      expect(problems).toEqual([]);
      expect(result()).toBe('the store');
      await heft.run();
      expect(heft.lines).toEqual(['Found 1 alias in tsconfig.json: @Store/*']);
    }, { production });
  });

  it('bundles styles, images and JSON, and folders with an index', async () => {
    await withProject(
      {
        'tsconfig.json': tsconfig({ '@Assets/*': ['./assets/*', '../temp/sass-ts/assets/*'], '@parts': ['./parts'] }, { rootDir: './src', rootDirs: ['./src', './temp/sass-ts'] }),
        'src/assets/Card.module.scss': '',
        'src/parts/index.ts': '',
        'lib/assets/Card.module.scss.css': '.card{}',
        'lib/assets/pic.png': 'x',
        'lib/assets/data.json': '{"a":1}',
        'lib/parts/index.js': "export default 'parts';",
        'lib/main.js': `import css from '@Assets/Card.module.scss'; import pic from '@Assets/pic.png'; import data from '@Assets/data'; import parts from '@parts';
          result.value = [css, pic, data.a, parts];`
      },
      async ({ build, result, problems }) => {
        await build();
        expect(problems).toEqual([]);
        expect(result()).toEqual(['.card{}', 'data:image/png;base64,eA==', 1, 'parts']);
      }
    );
  });

  it('keeps the query of an import', async () => {
    const main = "import { store } from '@Store/Store?one'; import * as two from '@Store/Store?two'; result.value = [store, two.store];";
    await withProject({ ...STORE, 'lib/main.js': main }, async ({ build, result, problems }) => {
      await build();
      expect(problems).toEqual([]);
      expect(result()).toEqual(['the store', 'the store']);
    });
  });

  it('finds a file whose name is not complete until the code runs', async () => {
    const main = "const name = 'Store'; result.value = require('@Store/' + name).store;";
    await withProject({ ...STORE, 'lib/main.js': main }, async ({ build, result, problems }) => {
      await build();
      expect(problems).toEqual([]);
      expect(result()).toBe('the store');
    });
  });

  it('uses the next target, and then the installed package', async () => {
    await withProject(
      {
        'tsconfig.json': tsconfig({ '@Two/*': ['./store/*', './second/*'], lib: ['../node_modules/@types/lib'], '*': ['./*'] }),
        'src/second/Other.ts': '',
        'lib/second/Other.js': "export default 'second';",
        'node_modules/@types/lib/index.d.ts': '',
        'node_modules/@types/lib/package.json': '{ "name": "@types/lib", "main": "" }',
        'node_modules/lib/index.js': "module.exports = 'the package';",
        'node_modules/plain/index.js': "module.exports = 'plain';",
        'lib/main.js': "import other from '@Two/Other'; import lib from 'lib'; import plain from 'plain'; import { store } from 'store/Store'; result.value = [other, lib, plain, store];"
      },
      async ({ build, result, problems }) => {
        await build();
        expect(problems).toEqual([]);
        expect(result()).toEqual(['second', 'the package', 'plain', 'the store']);
      }
    );
  });

  it('leaves the imports of installed packages alone', async () => {
    await withProject(
      {
        'tsconfig.json': tsconfig({ 'store/*': ['./store/*'] }),
        'node_modules/store/Store.js': "exports.store = 'their store';",
        'node_modules/other/index.js': "module.exports = require('store/Store').store;",
        'lib/main.js': "import { store } from 'store/Store'; import other from 'other'; result.value = [store, other];"
      },
      async ({ build, result, problems }) => {
        await build();
        expect(problems).toEqual([]);
        expect(result()).toEqual(['the store', 'their store']);
      }
    );
  });

  it('leaves the imports of linked packages outside the project alone', async () => {
    const linked = mkdtempSync(path.join(tmpdir(), 'linked-'));
    try {
      mkdirSync(path.join(linked, 'node_modules/@Store/Store'), { recursive: true });
      writeFileSync(path.join(linked, 'node_modules/@Store/Store/index.js'), "exports.store = 'their store';");
      writeFileSync(path.join(linked, 'index.js'), "module.exports = require('@Store/Store').store;");
      const main = "import { store } from '@Store/Store'; import other from 'linked'; result.value = [store, other];";
      await withProject({ ...STORE, 'lib/main.js': main }, async ({ heft, build, result, problems }) => {
        mkdirSync(path.join(heft.root, 'node_modules'));
        symlinkSync(linked, path.join(heft.root, 'node_modules/linked'), 'junction');
        await build();
        expect(problems).toEqual([]);
        expect(result()).toEqual(['the store', 'their store']);
      });
    } finally {
      rmSync(linked, { recursive: true });
    }
  });

  it('bundles the output when that folder is a symlink to another place', async () => {
    const output = mkdtempSync(path.join(tmpdir(), 'output-'));
    try {
      writeFileSync(path.join(output, 'main.js'), STORE['lib/main.js']);
      writeFileSync(path.join(output, 'Store.js'), "export const store = 'linked output';");
      const files = { 'tsconfig.json': tsconfig({ '@Store/*': ['./*'] }, { outDir: './out' }), 'webpack.config.js': CONFIG.replace('./lib/main.js', './out/main.js') };
      await withProject(files, async ({ heft, build, result, problems }) => {
        symlinkSync(output, path.join(heft.root, 'out'), 'junction');
        await build();
        expect(problems).toEqual([]);
        expect(result()).toBe('linked output');
      });
    } finally {
      rmSync(output, { recursive: true });
    }
  });

  it('reports an import that no target has, as webpack does', async () => {
    await withProject({ ...STORE, 'lib/main.js': "import '@Store/Gone';" }, async ({ build, problems }) => {
      await build();
      expect(problems.join()).toContain("Can't resolve '@Store/Gone'");
    });
  });

  it('lets resolve.alias of the project win', async () => {
    await withProject({ ...STORE, 'lib/mine.js': "export const store = 'mine';" }, async ({ heft, accessor, build, result }) => {
      accessor.hooks.onConfigure.tap({ name: 'project', stage: Number.MAX_SAFE_INTEGER }, (one) => {
        if (!Array.isArray(one)) one.resolve!.alias = { '@Store/Store': path.join(heft.root, 'lib/mine.js') };
      });
      await build();
      expect(result()).toBe('mine');
    });
  });

  it('keeps the tsconfig of webpack itself when the project sets it', async () => {
    const config = CONFIG.replace('alias: {}', "alias: {}, tsconfig: __dirname + '/their.json'");
    const files = { ...STORE, 'their.json': tsconfig({ '@Store/*': ['../theirs/*'] }), 'theirs/Store.js': "export const store = 'theirs';" };
    await withProject({ ...files, 'webpack.config.js': config }, async ({ build, result }) => {
      await build();
      expect(result()).toBe('theirs');
    });
  });

  it('gives the aliases to every config of a list, also without resolve', async () => {
    const list = `const resolve = { extensions: ['.js'] };
module.exports = ['a', 'b', 'c'].map((name) => ({ name, mode: 'none', context: __dirname, entry: './lib/main.js', output: { path: __dirname + '/dist', filename: name + '.js' }, ...(name === 'c' ? {} : { resolve }) }));\n`;
    await withProject({ ...STORE, 'webpack.config.js': list }, async ({ build, result, problems }) => {
      await build();
      expect(problems).toEqual([]);
      expect(['a.js', 'b.js', 'c.js'].map((file) => result(file))).toEqual(['the store', 'the store', 'the store']);
    });
  });

  it('reads another file with the tsconfig option', async () => {
    const files = { ...STORE, 'tsconfig.json': '{}', 'config/paths.json': JSON.stringify({ compilerOptions: { paths: { '@Store/*': ['../src/store/*'] } } }) };
    await withProject(files, async ({ heft, build, result }) => {
      await build();
      expect(result()).toBe('the store');
      await heft.run();
      expect(heft.lines).toEqual(['Found 1 alias in config/paths.json: @Store/*']);
    }, { options: { tsconfig: 'config/paths.json' } });
  });

  it('says that there is nothing to do without paths, and changes nothing', async () => {
    await withProject({ 'tsconfig.json': '{}', 'lib/main.js': 'result.value = 1;' }, async ({ heft, accessor, build, result }) => {
      let plugins: unknown = 'not called';
      accessor.hooks.onAfterConfigure.tap('test', (one) => void (plugins = Array.isArray(one) ? one : one.plugins));
      await build();
      expect(result()).toBe(1);
      expect(plugins).toBeUndefined();
      await heft.run();
      expect(heft.lines).toEqual(['Nothing to do: tsconfig.json has no "paths".']);
    });
  });

  it('names a target that does not exist', async () => {
    await withProject({ ...STORE, 'tsconfig.json': tsconfig({ '@Store/*': ['./gone/*', './store/*'] }) }, async ({ heft }) => {
      await heft.run();
      expect(heft.lines[1]).toBe('Skipped, because it does not exist: ./gone/* of "@Store/*"');
    });
  });

  it('fails its own task with the details, and the webpack task, and reads the file again after that', async () => {
    await withProject({ ...STORE, 'tsconfig.json': tsconfig({ '@Store/*': ['./gone/*'] }) }, async ({ heft, build, result }) => {
      await expect(heft.run()).rejects.toThrow('points to a folder or file that does not exist: "@Store/*" (./gone/*)');
      await expect(build()).rejects.toThrow('The bundle has no aliases, because the task "fake-task" failed. See its error.');
      expect(existsSync(path.join(heft.root, 'temp'))).toBe(false);

      heft.write('tsconfig.json', STORE['tsconfig.json']);
      await build();
      expect(result()).toBe('the store');
      await heft.run();
      expect(heft.lines).toEqual(['Found 1 alias in tsconfig.json: @Store/*']);
    });
  });

  it('does its work once in watch mode', async () => {
    await withProject(STORE, async ({ heft }) => {
      await heft.run();
      heft.write('tsconfig.json', '{}');
      await heft.run();
      expect(heft.lines).toEqual([]);
    });
  });

  it('leaves the aliases for Jest, and says so when the phase has no webpack task', async () => {
    await withFakeHeft(
      new PathAliasesPlugin(),
      undefined,
      { ...STORE, 'src/store/Store.ts': '' },
      async (heft) => {
        await heft.run();
        expect(heft.lines[1]).toMatch(/^The bundle has no aliases: this phase has no webpack task/);
        expect(JSON.parse(readFileSync(path.join(heft.root, 'temp/heft-path-aliases-plugin.json'), 'utf-8'))).toEqual({
          aliases: [{ name: '@Store/*', targets: [{ file: 'store/*', compiled: true }] }]
        });
      },
      { configuration }
    );
  });
});
