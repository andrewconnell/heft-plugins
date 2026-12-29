import { existsSync, readFileSync, readdirSync, realpathSync } from 'node:fs';
import { createRequire } from 'node:module';
import * as path from 'node:path';
import type { HeftConfiguration, IHeftTaskSession } from '@rushstack/heft';
import type { IWebpackPluginAccessor } from '@rushstack/heft-webpack5-plugin';
import { withFakeHeft, type IFakeHeft } from './fakeHeft.spec.util.js';
import WebpackConfigDumpPlugin, { type IWebpackConfigDumpPluginOptions } from './WebpackConfigDumpPlugin.js';

const load = createRequire(import.meta.url);
const WEBPACK = 'const webpack = require(' + JSON.stringify(load.resolve('webpack')) + ');\n';
const FOLDER = 'temp/webpack/config';

interface IWebpackTask {
  accessor: IWebpackPluginAccessor;
  apply(session: IHeftTaskSession, configuration: HeftConfiguration, options?: object): void;
}

interface IProject {
  heft: IFakeHeft;
  accessor: IWebpackPluginAccessor;
  errors: string[];
  /** Runs the real webpack task on the project's webpack.config.js. */
  build(): Promise<void>;
  /** The names in the default output folder. */
  written(): string[];
  read(file: string): any; // reason: each test knows the shape
}

/** A project with Microsoft's own webpack task, and this plugin. */
async function withWebpack(
  files: Record<string, string>,
  use: (project: IProject) => Promise<void>,
  { options, production }: { options?: IWebpackConfigDumpPluginOptions; production?: boolean } = {}
): Promise<void> {
  const Webpack5Plugin = load('@rushstack/heft-webpack5-plugin/lib/Webpack5Plugin').default as new () => IWebpackTask;
  const task = new Webpack5Plugin();
  let run: (() => Promise<void>) | undefined;
  const errors: string[] = [];
  const quiet = (): void => {};
  const session = {
    parameters: { production: production ?? false, watch: false, getFlagParameter: () => ({ value: false }) },
    hooks: {
      run: { tapPromise: (_name: string, callback: () => Promise<void>) => (run = callback) },
      runIncremental: { tapPromise: quiet }
    },
    logger: {
      emitError: (error: Error) => errors.push(error.message),
      emitWarning: quiet,
      terminal: { writeLine: quiet, writeVerboseLine: quiet, writeDebugLine: quiet }
    }
  } as unknown as IHeftTaskSession;
  const accessors = {
    get '@rushstack/heft-webpack5-plugin/webpack5-plugin'(): object {
      return task.accessor;
    }
  };
  await withFakeHeft(
    new WebpackConfigDumpPlugin(),
    options,
    files,
    async (heft) => {
      const configuration = {
        buildFolderPath: heft.root,
        rigPackageResolver: { resolvePackageAsync: async () => load.resolve('webpack') }
      } as unknown as HeftConfiguration;
      task.apply(session, configuration);
      const folder = path.join(heft.root, FOLDER);
      await use({
        heft,
        accessor: task.accessor,
        errors,
        build: async () => run?.(),
        written: () => (existsSync(folder) ? readdirSync(folder).sort() : []),
        read: (file) => JSON.parse(readFileSync(path.join(heft.root, file), 'utf-8'))
      });
    },
    { accessors, production }
  );
}

const PROJECT = {
  'src/index.js': 'console.log(API);\n',
  'webpack.config.js': `${WEBPACK}module.exports = ({ production }) => ({
    mode: production ? 'production' : 'development',
    context: __dirname,
    entry: './src/index.js',
    output: { path: __dirname + '/dist' },
    module: { rules: [{ test: /\\.css$/, use: function pickLoader() { return []; } }] },
    plugins: [new webpack.DefinePlugin({ API: JSON.stringify('api-value') })]
  });\n`
};

describe('WebpackConfigDumpPlugin', () => {
  it('writes the config of a real webpack build', async () => {
    await withWebpack(PROJECT, async ({ heft, build, read, errors }) => {
      await build();
      expect(errors).toEqual([]);
      expect(existsSync(path.join(heft.root, 'dist/main.js'))).toBe(true);
      // macOS has a link in the path of its temporary folder
      const root = realpathSync(heft.root);
      expect(read(`${FOLDER}/webpack.dev.json`)).toEqual({
        mode: 'development',
        context: root,
        entry: './src/index.js',
        output: { path: path.join(root, 'dist') },
        module: { rules: [{ test: '/\\.css$/', use: '[function pickLoader]' }] },
        plugins: [{ $class: 'DefinePlugin', definitions: { API: '[hidden]' } }]
      });
      expect(heft.lines).toEqual([`Wrote ${FOLDER}/webpack.dev.json`]);
    });
  });

  it('keeps the config of a production build in its own file', async () => {
    const files = { ...PROJECT, [`${FOLDER}/webpack.dev.json`]: '{}' };
    await withWebpack(
      files,
      async ({ build, read, written }) => {
        await build();
        expect(written()).toEqual(['webpack.dev.json', 'webpack.json']);
        expect(read(`${FOLDER}/webpack.json`)).toMatchObject({ mode: 'production' });
      },
      { production: true }
    );
  });

  it('names the file of a build that serves', async () => {
    let write: ((config: object) => Promise<void>) | undefined;
    const accessor = {
      parameters: { isServeMode: true },
      hooks: {
        onLoadConfiguration: { tapPromise: () => {} },
        onAfterConfigure: { tapPromise: (_tap: object, callback: (config: object) => Promise<void>) => (write = callback) }
      }
    };
    await withFakeHeft(
      new WebpackConfigDumpPlugin(),
      undefined,
      {},
      async (heft) => {
        await write?.({ devServer: { port: 4321 } });
        expect(readdirSync(path.join(heft.root, FOLDER))).toEqual(['webpack.dev.serve.json']);
      },
      { accessors: { '@rushstack/heft-webpack5-plugin/webpack5-plugin': accessor } }
    );
  });

  it('sees what other plugins change, also the ones that run last', async () => {
    await withWebpack(PROJECT, async ({ accessor, build, read }) => {
      const last = Number.MAX_SAFE_INTEGER;
      accessor.hooks.onConfigure.tapPromise({ name: 'last', stage: last }, async (config: any) => { // reason: a test config
        await new Promise((resolve) => setTimeout(resolve, 5));
        config.name = 'changed';
      });
      accessor.hooks.onAfterConfigure.tap('after', (config: any) => { // reason: a test config
        config.amd = false;
      });
      await build();
      expect(read(`${FOLDER}/webpack.dev.json`)).toMatchObject({ name: 'changed', amd: false });
    });
  });

  it('writes a list when the project has more than one config', async () => {
    const files = {
      'src/index.js': '',
      'webpack.config.js': `module.exports = ['a', 'b'].map((name) => ({ name, mode: 'none', context: __dirname, entry: './src/index.js', output: { path: __dirname + '/dist', filename: name + '.js' } }));\n`
    };
    await withWebpack(files, async ({ build, read, errors }) => {
      await build();
      expect(errors).toEqual([]);
      expect(read(`${FOLDER}/webpack.dev.json`)).toMatchObject([{ name: 'a' }, { name: 'b' }]);
    });
  });

  it('uses outputFolder', async () => {
    await withWebpack(
      PROJECT,
      async ({ build, read, written }) => {
        await build();
        expect(read('temp/other/webpack.dev.json')).toMatchObject({ mode: 'development' });
        expect(written()).toEqual([]);
      },
      { options: { outputFolder: 'temp/other' } }
    );
  });

  it('removes its old file when there is no config, and leaves other files alone', async () => {
    const files = { [`${FOLDER}/webpack.dev.json`]: '{}', [`${FOLDER}/notes.txt`]: 'mine' };
    await withWebpack(files, async ({ build, written }) => {
      await build();
      expect(written()).toEqual(['notes.txt']);
    });
  });

  it('removes its old file when the config cannot be loaded', async () => {
    const files = { [`${FOLDER}/webpack.dev.json`]: '{}', 'webpack.config.js': 'throw new Error("broken");\n' };
    await withWebpack(files, async ({ build, written, errors }) => {
      await build();
      expect(errors).toEqual([expect.stringContaining('broken')]);
      expect(written()).toEqual([]);
    });
  });

  it('fails the webpack task, and names the option, when it cannot write', async () => {
    await withWebpack(
      { ...PROJECT, blocked: 'a file' },
      async ({ heft, build }) => {
        await expect(build()).rejects.toThrow(/^Could not write blocked\/webpack\.dev\.json: .*"outputFolder" option.*"blocked"/);
        expect(readFileSync(path.join(heft.root, 'blocked'), 'utf-8')).toBe('a file');
      },
      { options: { outputFolder: 'blocked' } }
    );
  });

  it('fails the webpack task, and names the option, when it can remove the old file and not write the new one', async () => {
    await withWebpack(PROJECT, async ({ heft, accessor, build }) => {
      // the old file is gone by now, so only the write can fail
      accessor.hooks.onConfigure.tap('block', () => heft.write(FOLDER, 'a file'));
      await expect(build()).rejects.toThrow(/^Could not write temp\/webpack\/config\/webpack\.dev\.json: .*"outputFolder" option/);
      expect(heft.lines).toEqual([]);
    });
  });

  it('says once that there is no webpack task, and lets the build pass', async () => {
    await withFakeHeft(new WebpackConfigDumpPlugin(), undefined, {}, async (heft) => {
      await heft.run();
      expect(heft.errors).toEqual([]);
      expect(heft.lines).toEqual([expect.stringContaining('no webpack task')]);
      // watch mode runs it again
      await heft.run();
      expect(heft.lines).toEqual([]);
    });
  });

  it('says nothing about a missing webpack task when there is one', async () => {
    await withWebpack(PROJECT, async ({ heft }) => {
      await heft.run();
      expect(heft.lines).toEqual([]);
    });
  });
});
