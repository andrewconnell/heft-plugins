import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import * as path from 'node:path';
import { runInNewContext } from 'node:vm';
import type { HeftConfiguration, IHeftTaskSession } from '@rushstack/heft';
import type { IWebpackPluginAccessor } from '@rushstack/heft-webpack5-plugin';
import DefinePlugin from './DefinePlugin.js';
import { withFakeHeft, type IFakeHeft } from './fakeHeft.spec.util.js';
import type { IDefinePluginOptions } from './values.js';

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

interface ISetup {
  options?: IDefinePluginOptions;
  env?: Record<string, string>;
  production?: boolean;
}

/** A webpack.config.js with SPFx's own DefinePlugin, and `more` plugins. */
const config = (more: string = ''): string => `const webpack = require(${JSON.stringify(load.resolve('webpack'))});
module.exports = ({ production }) => ({
  mode: production ? 'production' : 'development',
  devtool: false,
  context: __dirname,
  entry: './src/index.js',
  output: { path: __dirname + '/dist' },
  plugins: [new webpack.DefinePlugin({ DEBUG: !production, 'process.env': { NODE_ENV: production ? '"production"' : '"development"' } }), ${more}]
});\n`;

/** A project whose code puts `code` in `result`, with Microsoft's own webpack task and this plugin. */
async function withProject(
  code: string,
  { options, env = {}, production = false }: ISetup,
  use: (project: IProject) => Promise<void>,
  files: Record<string, string> = {}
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
  const before = { ...process.env };
  try {
    await withFakeHeft(
      new DefinePlugin(),
      options,
      { 'src/index.js': `result.value = ${code};\n`, 'webpack.config.js': config(), ...files },
      async (heft) => {
        // After the plugin is applied, as a task before webpack does it.
        Object.assign(process.env, env);
        const configuration = {
          buildFolderPath: heft.root,
          rigPackageResolver: { resolvePackageAsync: async () => load.resolve('webpack') }
        } as unknown as HeftConfiguration;
        task.apply(session, configuration);
        await use({
          heft,
          accessor: task.accessor,
          problems,
          build: async () => run?.(),
          result: (file = 'main.js') => {
            const result: { value?: unknown } = {};
            runInNewContext(readFileSync(path.join(heft.root, 'dist', file), 'utf-8'), { result });
            // Objects of another context are not equal to those of this one.
            return result.value === undefined ? undefined : JSON.parse(JSON.stringify(result.value));
          }
        });
      },
      { accessors, production }
    );
  } finally {
    for (const name of Object.keys(process.env)) if (!(name in before)) delete process.env[name];
    Object.assign(process.env, before);
  }
}

describe('DefinePlugin', () => {
  it.each([false, true])('gives the code the variables with the prefix, production: %s', async (production) => {
    const env = { WEBPACK__API: 'https://example.com', OTHER: 'other-value' };
    await withProject('[WEBPACK__API, typeof WEBPACK__API, typeof OTHER]', { env, production }, async ({ heft, build, result, problems }) => {
      await build();
      expect(problems).toEqual([]);
      expect(result()).toEqual(['https://example.com', 'string', 'undefined']);
      expect(heft.lines).toEqual(['The code gets WEBPACK__API']);
    });
  });

  it('uses another prefix in place of the default', async () => {
    const setup = { options: { prefix: 'APP_' }, env: { APP_A: '1', WEBPACK__A: '2' } };
    await withProject('[APP_A, typeof WEBPACK__A]', setup, async ({ build, result }) => {
      await build();
      expect(result()).toEqual(['1', 'undefined']);
    });
  });

  it('gives mapped names, next to what SPFx sets in process.env', async () => {
    const setup = { options: { map: { 'process.env.API': 'MY_API', FLAG: 'MY_FLAG' } }, env: { MY_API: 'a', MY_FLAG: 'false' } };
    await withProject('[process.env.API, FLAG, process.env.NODE_ENV, DEBUG]', setup, async ({ heft, build, result, problems }) => {
      await build();
      expect(problems).toEqual([]);
      expect(result()).toEqual(['a', 'false', 'development', true]);
      expect(heft.lines).toEqual(['The code gets process.env.API, FLAG']);
    });
  });

  it.each([
    ['quotes', `it's "quoted" \`and\` \\ more`],
    ['code', `"); result.value = "injected"; ("`],
    ['a template', '${1 + 1}'],
    ['a number', '42'],
    ['lines', 'one\ntwo\r\n\u2028three'],
    ['a script tag', '</script><script>'],
    ['nothing', '']
  ])('gives a value with %s as the same text', async (_what, value) => {
    for (const production of [false, true]) {
      await withProject('WEBPACK__VALUE', { env: { WEBPACK__VALUE: value }, production }, async ({ build, result }) => {
        await build();
        expect(result()).toBe(value);
      });
    }
  });

  it('gives undefined, names the variable and passes when a mapped variable is not set', async () => {
    await withProject("API ?? 'default'", { options: { map: { API: 'NOT_SET_API' } } }, async ({ heft, build, result, problems }) => {
      await build();
      expect(problems).toEqual([]);
      expect(result()).toBe('default');
      expect(heft.lines).toEqual([
        'No values for the code: no variable starts with "WEBPACK__", and none in "map" is set.',
        'Undefined in the code, because the variable in "map" is not set: API (NOT_SET_API)'
      ]);
    });
  });

  it('fails the webpack task when a required variable is not set', async () => {
    await withProject('1', { options: { required: ['WEBPACK__GONE'] } }, async ({ build }) => {
      await expect(build()).rejects.toThrow(/"required" option .* not set, or are empty: WEBPACK__GONE\. Set them in the environment\.$/);
    });
  });

  it('says that there is nothing to do, and changes nothing, without variables', async () => {
    await withProject('1', {}, async ({ heft, accessor, build, result }) => {
      let plugins = 0;
      accessor.hooks.onAfterConfigure.tap('test', (one) => void (plugins = Array.isArray(one) ? -1 : one.plugins!.length));
      await build();
      expect(result()).toBe(1);
      expect(plugins).toBe(1);
      expect(heft.lines).toEqual(['No values for the code: no variable starts with "WEBPACK__".']);
    });
  });

  it('names variables that code cannot use', async () => {
    await withProject('1', { env: { 'WEBPACK__A-B': 'hidden-value' } }, async ({ heft, build }) => {
      await build();
      expect(heft.lines[1]).toBe('Skipped, because code cannot use these names: WEBPACK__A-B. Name them in "map".');
    });
  });

  describe('with an env file', () => {
    const file = 'config/define.env';

    it('counts the lines that are not NAME=value, and shows no part of them', async () => {
      const text = 'WEBPACK__KEY: https://h/?tok=HIDDENTAIL\nWEBPACK__TOK HIDDENBASE64==\n';
      const setup = { options: { envFile: file }, env: { 'WEBPACK__A-B': 'x' } };
      await withProject(
        '1',
        setup,
        async ({ heft, build }) => {
          await build();
          expect(heft.lines).toEqual([
            'No values for the code: no variable starts with "WEBPACK__".',
            'Skipped, because code cannot use these names: WEBPACK__A-B. Name them in "map".',
            'Skipped 2 entries of config/define.env that start with "WEBPACK__" and are not NAME=value. Check the file.'
          ]);
        },
        { [file]: text }
      );
    });

    it('shows a name from the file only when the environment or an option has it too', async () => {
      // the last line has no space before its value, so it looks like a name
      const text = 'WEBPACK__A=1\nWEBPACK__B=2\nWEBPACK__C=3\nWEBPACK__TOKHIDDENBASE64==\n';
      const setup = {
        options: { envFile: file, map: { MINE: 'WEBPACK__C' }, required: ['WEBPACK__A'] },
        env: { WEBPACK__B: 'x' }
      };
      await withProject(
        '[WEBPACK__A, WEBPACK__B, WEBPACK__C, MINE]',
        setup,
        async ({ heft, accessor, build, result }) => {
          let seen = '';
          accessor.hooks.onAfterConfigure.tap('test', (one) => void (seen = JSON.stringify(one)));
          await build();
          expect(result()).toEqual(['1', 'x', '3', '3']);
          expect(heft.lines).toEqual([
            'The code gets WEBPACK__A, WEBPACK__B, WEBPACK__C, MINE, 1 more name that only config/define.env has'
          ]);
          expect(seen).not.toContain('HIDDEN');
        },
        { [file]: text }
      );
    });

    it('counts the names when only the file has them', async () => {
      await withProject(
        'WEBPACK__A',
        { options: { envFile: file } },
        async ({ heft, build, result }) => {
          await build();
          expect(result()).toBe('1');
          expect(heft.lines).toEqual(['The code gets 2 names that only config/define.env has']);
        },
        { [file]: 'WEBPACK__A=1\nWEBPACK__B=2\n' }
      );
    });
  });

  it('shows no name that only the file has when two tasks set it', async () => {
    const setup = { options: { envFile: 'app.env' } };
    await withProject(
      '1',
      setup,
      async ({ accessor, build }) => {
        accessor.hooks.onConfigure.tap({ name: 'second', stage: 1 }, (one) => {
          if (Array.isArray(one)) return;
          const mine = one.plugins!.at(-1) as object;
          one.plugins!.push(new (mine.constructor as any)(new Map([['WEBPACK__TOKHIDDENBASE64', 'x']]))); // reason: the class is internal
        });
        const error = await build().then(() => undefined, (reason: Error) => reason);
        expect(error?.message).toContain('both set 1 name that only app.env has. ');
        expect(error?.message).not.toContain('HIDDEN');
      },
      { 'app.env': 'WEBPACK__TOKHIDDENBASE64==' }
    );
  });

  it('gives values to every config of a list, also without plugins', async () => {
    const list = `module.exports = ['a', 'b'].map((name) => ({ name, mode: 'none', context: __dirname, entry: './src/index.js', output: { path: __dirname + '/dist', filename: name + '.js' } }));\n`;
    await withProject(
      'WEBPACK__API',
      { env: { WEBPACK__API: 'x' } },
      async ({ build, result }) => {
        await build();
        expect([result('a.js'), result('b.js')]).toEqual(['x', 'x']);
      },
      { 'webpack.config.js': list }
    );
  });

  it('keeps values out of the config that other plugins can read', async () => {
    await withProject('1', { env: { WEBPACK__API: 'hidden-value' } }, async ({ accessor, build }) => {
      let seen = '';
      accessor.hooks.onAfterConfigure.tap('test', (one) => void (seen = JSON.stringify(one)));
      await build();
      expect(seen).toContain('"plugins":[');
      expect(seen).not.toContain('hidden-value');
    });
  });

  describe('when another plugin sets the same name', () => {
    const env = { MINE: 'hidden-value', WEBPACK__API: 'hidden-value' };

    it.each([
      ['DEBUG', ''],
      ['process.env.NODE_ENV', ''],
      ['process.env', ''],
      ['process', ''],
      ['process.env.API', "new webpack.EnvironmentPlugin({ API: 'theirs' })"],
      ['A.B', "new webpack.DefinePlugin({ A: { B: '1' } })"]
    ])('fails the webpack task and names %s', async (name, more) => {
      await withProject(
        '1',
        { options: { map: { [name]: 'MINE' } }, env: { MINE: 'hidden-value' } },
        async ({ build }) => {
          const error = await build().then(() => undefined, (reason: Error) => reason);
          expect(error?.message).toContain(`both set ${name}. `);
          expect(error?.message).not.toContain('hidden-value');
        },
        { 'webpack.config.js': config(more) }
      );
    });

    it('sees a plugin that the project adds last', async () => {
      await withProject('1', { env }, async ({ accessor, build }) => {
        const { DefinePlugin: Webpacks } = load('webpack');
        accessor.hooks.onConfigure.tap({ name: 'last', stage: Number.MAX_SAFE_INTEGER }, (one) => {
          if (!Array.isArray(one)) one.plugins!.push(new Webpacks({ WEBPACK__API: '"theirs"' }));
        });
        await expect(build()).rejects.toThrow('both set WEBPACK__API. ');
      });
    });

    it('sees a second task of this plugin', async () => {
      await withProject('1', { env }, async ({ accessor, build }) => {
        accessor.hooks.onConfigure.tap({ name: 'second', stage: 1 }, (one) => {
          if (Array.isArray(one)) return;
          const mine = one.plugins!.at(-1) as object;
          one.plugins!.push(new (mine.constructor as any)(new Map([['WEBPACK__API', 'x']]))); // reason: the class is internal
        });
        await expect(build()).rejects.toThrow('both set WEBPACK__API. ');
      });
    });

    it('lets the project remove the values', async () => {
      const setup = { options: { map: { DEBUG: 'MINE' } }, env: { MINE: 'x' } };
      await withProject('DEBUG', setup, async ({ accessor, build, result }) => {
        accessor.hooks.onConfigure.tap({ name: 'last', stage: Number.MAX_SAFE_INTEGER }, (one) => {
          if (!Array.isArray(one)) one.plugins!.pop();
        });
        await build();
        expect(result()).toBe(true);
      });
    });
  });

  it('says once that there is no webpack task, and lets the build pass', async () => {
    await withFakeHeft(new DefinePlugin(), undefined, {}, async (heft) => {
      await heft.run();
      expect(heft.errors).toEqual([]);
      expect(heft.lines).toEqual([expect.stringContaining('no webpack task')]);
      // watch mode runs it again
      await heft.run();
      expect(heft.lines).toEqual([]);
    });
  });

  it('says nothing about a missing webpack task when there is one', async () => {
    await withProject('1', {}, async ({ heft }) => {
      await heft.run();
      expect(heft.lines).toEqual([]);
    });
  });
});
