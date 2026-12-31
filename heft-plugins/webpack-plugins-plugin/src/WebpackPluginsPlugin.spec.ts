import { readFileSync, symlinkSync } from 'node:fs';
import { createRequire } from 'node:module';
import * as path from 'node:path';
import { pathToFileURL } from 'node:url';
import * as vm from 'node:vm';
import type { HeftConfiguration, IHeftTaskPlugin, IHeftTaskSession } from '@rushstack/heft';
import type { IWebpackPluginAccessor } from '@rushstack/heft-webpack5-plugin';
import { withFakeHeft, type IFakeHeft } from './fakeHeft.spec.util.js';
import type { IWebpackPluginsPluginOptions } from './WebpackPluginsPlugin.js';

// Jest finds and loads packages in its own way, and that is what this
// plugin is about. So the tests run the compiled plugin, and the packages,
// with the module loader of Node.js. `npm test` compiles first.
const nodeImport = vm.compileFunction('return import(name)', ['name'], {
  importModuleDynamically: vm.constants.USE_MAIN_CONTEXT_DEFAULT_LOADER
}) as (name: string) => Promise<any>; // reason: each caller knows the module

const load = createRequire(import.meta.url);
const WEBPACK = load.resolve('webpack');
const WEBPACK_FOLDER = path.dirname(load.resolve('webpack/package.json'));
const WEBPACK_VERSION = (load('webpack/package.json') as { version: string }).version;
const LIB = pathToFileURL(path.resolve(import.meta.dirname, '../lib/index.js')).href;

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
  /** The message that the build fails with. */
  failure(): Promise<string>;
  read(file: string): string;
}

const newPlugin = async (): Promise<IHeftTaskPlugin<IWebpackPluginsPluginOptions>> => new (await nodeImport(LIB)).default();

/** A project with Microsoft's own webpack task, and this plugin. */
async function withWebpack(
  plugins: IWebpackPluginsPluginOptions['plugins'],
  files: Record<string, string>,
  use: (project: IProject) => Promise<void>,
  { webpackFolder = WEBPACK_FOLDER }: { webpackFolder?: string | null } = {}
): Promise<void> {
  const { default: Webpack5Plugin } = (await nodeImport(pathToFileURL(load.resolve('@rushstack/heft-webpack5-plugin/lib/Webpack5Plugin')).href))
    .default as { default: new () => IWebpackTask };
  const task = new Webpack5Plugin();
  let run: (() => Promise<void>) | undefined;
  const errors: string[] = [];
  const quiet = (): void => {};
  const session = {
    parameters: { production: false, watch: false, getFlagParameter: () => ({ value: false }) },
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
  const rigPackageResolver = {
    resolvePackageAsync: async () => {
      if (webpackFolder === null) throw new Error('Unable to resolve "webpack"');
      return webpackFolder;
    }
  };
  // The fake Heft knows only the project's folder.
  const plugin = await newPlugin();
  const withResolver: IHeftTaskPlugin<IWebpackPluginsPluginOptions> = {
    apply: (fake, { buildFolderPath }, options) =>
      plugin.apply(fake, { buildFolderPath, rigPackageResolver } as unknown as HeftConfiguration, options)
  };
  await withFakeHeft(
    withResolver,
    { plugins },
    { ...PROJECT, ...files },
    async (heft) => {
      task.apply(session, { buildFolderPath: heft.root, rigPackageResolver } as unknown as HeftConfiguration);
      const build = async (): Promise<void> => run?.();
      await use({
        heft,
        accessor: task.accessor,
        errors,
        build,
        failure: async () => {
          try {
            await build();
          } catch (error) {
            return (error as Error).message;
          }
          throw new Error('The build passed');
        },
        read: (file) => readFileSync(path.join(heft.root, file), 'utf-8')
      });
    },
    { accessors }
  );
}

const PROJECT = {
  'package.json': '{ "name": "project" }',
  'src/index.js': 'console.log("hello");\n',
  'webpack.config.js': `module.exports = {
    mode: 'development', devtool: false, context: __dirname, entry: './src/index.js', output: { path: __dirname + '/dist' }
  };\n`
};

/** The source of a plugin that writes `<name>.txt` with its arguments. */
const writer = (name: string): string => `class ${name} {
  constructor(...args) { this.args = args; }
  apply(compiler) {
    if (this.compiler) throw new Error('two compilers share a plugin');
    this.compiler = compiler;
    compiler.hooks.thisCompilation.tap('${name}', (compilation) => {
      const file = [compiler.options.name, this.args[0]?.file ?? '${name}'].filter(Boolean).join('-') + '.txt';
      compilation.emitAsset(file, new compiler.webpack.sources.RawSource(JSON.stringify(this.args)));
    });
  }
}\n`;

const cjs = (name: string, code: string, pkg: object = {}): Record<string, string> => ({
  [`node_modules/${name}/package.json`]: JSON.stringify({ name, version: '1.0.0', main: 'index.js', ...pkg }),
  [`node_modules/${name}/index.js`]: code
});

const esm = (name: string, code: string): Record<string, string> =>
  cjs(name, code, { main: undefined, type: 'module', exports: { import: './index.js' } });

describe('WebpackPluginsPlugin', () => {
  describe('finds the plugin in', () => {
    const cases: [string, object, Record<string, string>][] = [
      ['a CommonJS package that is a class', {}, cjs('demo', `${writer('Demo')}module.exports = Demo;`)],
      ['a CommonJS package with a default export', {}, cjs('demo', `${writer('Demo')}exports.__esModule = true; exports.default = Demo; exports.other = 1;`)],
      ['a CommonJS package with a named export', { export: 'Demo' }, cjs('demo', `${writer('Demo')}module.exports = { Demo, Other: class { apply() {} } };`)],
      ['a CommonJS package whose names Node.js cannot see', { export: 'Demo' }, cjs('demo', `${writer('Demo')}module.exports = Object.assign(() => {}, { ['De' + 'mo']: Demo });`)],
      ['a package with one plugin and other exports', {}, cjs('demo', `${writer('Demo')}module.exports = { Demo, start() {}, Helper: class {} };`)],
      ['an ESM-only package', {}, esm('demo', `${writer('Demo')}export default Demo;`)],
      ['an ESM-only package that waits when it loads', {}, esm('demo', `await null;\n${writer('Demo')}export default Demo;`)],
      ['an ESM-only package with a named export', { export: 'Demo' }, esm('demo', `${writer('Demo')}export { Demo }; export class Other { apply() {} }`)],
      ['a default export next to other plugins', {}, esm('demo', `${writer('Demo')}export { Demo as default }; export class Other { apply() {} }`)],
      ['the export "default"', { export: 'default' }, esm('demo', `${writer('Demo')}export { Demo as default }; export class Other { apply() {} }`)],
      [
        'the only plugin next to a default export that is a function',
        {},
        cjs('demo', `${writer('Demo')}module.exports = function loader() { throw new Error('called'); }; module.exports.Demo = Demo;`)
      ],
      [
        'the only plugin next to a default export that is an arrow function',
        {},
        esm('demo', `${writer('Demo')}export default () => { throw new Error('called'); }; export { Demo };`)
      ],
      ['a default export that is an arrow function', {}, cjs('demo', `${writer('Demo')}module.exports = (...args) => new Demo(...args);`)],
      [
        'an arrow function in an ESM-only package, next to other exports',
        {},
        esm('demo', `${writer('Demo')}export default (...args) => new Demo(...args); export const raw = () => { throw new Error('called'); };`)
      ],
      [
        'an arrow function with a name',
        { export: 'demo' },
        cjs('demo', `${writer('Demo')}module.exports = { demo: (...args) => new Demo(...args), Other: class { apply() {} } };`)
      ],
      ['a function that returns a plugin', {}, cjs('demo', `${writer('Demo')}module.exports = function demo(...args) { return new Demo(...args); };`)],
      [
        'a package with an export that cannot be read',
        {},
        cjs('demo', `${writer('Demo')}module.exports = { Demo, get broken() { throw new Error('gone'); } };`)
      ],
      ['a class that gets apply when it is created', {}, cjs('demo', `${writer('Base')}module.exports = class { apply = (compiler) => new Base().apply(compiler); };`)]
    ];
    it.each(cases)('%s', async (_name, entry, files) => {
      await withWebpack([{ package: 'demo', ...entry }], files, async ({ heft, build, errors, read }) => {
        await build();
        expect(errors).toEqual([]);
        expect(read(files === cases.at(-1)?.[2] ? 'dist/Base.txt' : 'dist/Demo.txt')).toBe('[]');
        expect(heft.lines).toEqual([expect.stringMatching(/^Added 1 webpack plugin: demo/)]);
      });
    });
  });

  it('finds a package in a scope, and a file in a package without its extension', async () => {
    const files = {
      ...cjs('@scope/demo', ''),
      'node_modules/@scope/demo/dist/plugin.js': `${writer('Demo')}module.exports = Demo;`
    };
    await withWebpack([{ package: '@scope/demo/dist/plugin' }], files, async ({ build, read }) => {
      await build();
      expect(read('dist/Demo.txt')).toBe('[]');
    });
  });

  it('finds a package that pnpm links into node_modules, and what that package needs', async () => {
    const store = 'node_modules/.pnpm/demo@1.0.0/node_modules';
    const files = {
      [`${store}/demo/package.json`]: '{ "name": "demo", "main": "index.js" }',
      [`${store}/demo/index.js`]: 'module.exports = require("needed");',
      [`${store}/needed/index.js`]: `${writer('Demo')}module.exports = Demo;`
    };
    await withWebpack([{ package: 'demo' }], files, async ({ heft, build, read }) => {
      symlinkSync('.pnpm/demo@1.0.0/node_modules/demo', path.join(heft.root, 'node_modules/demo'));
      await build();
      expect(read('dist/Demo.txt')).toBe('[]');
    });
  });

  it('adds the same package twice, each with its options, after the plugins that are there', async () => {
    const entries = [
      { package: 'demo', options: { file: 'one', list: [1, { a: null }] } },
      { package: 'demo', options: { file: 'two' } }
    ];
    const files = {
      ...cjs('demo', `${writer('Demo')}module.exports = Demo;`),
      'webpack.config.js': `${PROJECT['webpack.config.js']}module.exports.plugins = [new (class Existing { apply() {} })()];\n`
    };
    await withWebpack(entries, files, async ({ heft, accessor, build, read }) => {
      const names: string[] = [];
      accessor.hooks.onAfterConfigure.tap('look', (config: any) => { // reason: a test config
        names.push(...config.plugins.map((plugin: object) => plugin.constructor.name));
      });
      await build();
      expect(names).toEqual(['Existing', 'Demo', 'Demo']);
      expect(JSON.parse(read('dist/one.txt'))).toEqual([entries[0]?.options]);
      expect(JSON.parse(read('dist/two.txt'))).toEqual([entries[1]?.options]);
      expect(heft.lines).toEqual(['Added 2 webpack plugins: demo, demo']);
    });
  });

  it('gives a plugin options that are not an object, and a value that is false', async () => {
    const files = cjs('demo', `${writer('Demo')}module.exports = Demo;`);
    for (const options of ['text', ['a'], false, null]) {
      await withWebpack([{ package: 'demo', options }], files, async ({ build, read }) => {
        await build();
        expect(JSON.parse(read('dist/Demo.txt'))).toEqual([options]);
      });
    }
  });

  it('creates a plugin for each config of a list, with its own options', async () => {
    const files = {
      ...cjs('demo', `${writer('Demo')}module.exports = class extends Demo {
        constructor(options) { super(options); options.count = (options.count ?? 0) + 1; }
      };`),
      'webpack.config.js': `const plugins = [];
        module.exports = ['a', 'b'].map((name) => ({
          name, plugins, mode: 'none', context: __dirname, entry: './src/index.js', output: { path: __dirname + '/dist', filename: name + '.js' }
        }));\n`
    };
    await withWebpack([{ package: 'demo', options: { file: 'x' } }], files, async ({ heft, build, errors, read }) => {
      await build();
      expect(errors).toEqual([]);
      for (const name of ['a', 'b']) expect(JSON.parse(read(`dist/${name}-x.txt`))).toEqual([{ file: 'x', count: 1 }]);
      expect(heft.lines).toEqual(['Added 1 webpack plugin to each of 2 configs: demo']);
    });
  });

  describe('webpack', () => {
    it("adds webpack's own plugins from the webpack that runs the build", async () => {
      const entries = [
        { package: 'webpack', export: 'BannerPlugin', options: { banner: 'made by a test' } },
        // works only with the webpack that it belongs to
        { package: 'webpack/lib/optimize/LimitChunkCountPlugin', options: { maxChunks: 1 } }
      ];
      // a package that the project happens to have is not the one
      const other = cjs('webpack', 'throw new Error("the wrong webpack");');
      const files = { ...other, 'src/index.js': 'import("./later.js");\n', 'src/later.js': 'console.log("later");\n' };
      await withWebpack(entries, files, async ({ heft, build, errors, read }) => {
        await build();
        expect(errors).toEqual([]);
        expect(read('dist/main.js')).toMatch(/^\/\*! made by a test \*\/[\s\S]*console\.log\(\\?"later/);
        expect(heft.lines).toEqual(['Added 2 webpack plugins: webpack BannerPlugin, webpack/lib/optimize/LimitChunkCountPlugin']);
      });
    });

    it('is the same webpack as the one that runs the build', async () => {
      const loaded = (await nodeImport(pathToFileURL(WEBPACK).href)).default;
      await withWebpack([{ package: 'webpack', export: 'BannerPlugin', options: 'x' }], {}, async ({ accessor, build }) => {
        let plugin: object | undefined;
        accessor.hooks.onAfterConfigure.tap('look', (config: any) => (plugin = config.plugins[0])); // reason: a test config
        await build();
        expect(plugin?.constructor === loaded.BannerPlugin).toBe(true);
      });
    });

    it('needs an export, and lists them without the warnings of deprecated ones', async () => {
      await withWebpack([{ package: 'webpack' }], {}, async ({ failure }) => {
        // Jest gives a test a copy of process
        const real = (await nodeImport('node:process')).default as NodeJS.Process;
        const warnings: string[] = [];
        const warn = (warning: Error): void => void warnings.push(warning.message);
        real.on('warning', warn);
        const message = await failure();
        // Node.js emits warnings in a later tick
        await new Promise((resolve) => setImmediate(resolve));
        real.off('warning', warn);
        expect(warnings).toEqual([]);
        expect(real.noDeprecation).toBeFalsy();
        expect(message).toMatch(/"plugins\[0\]" \(webpack\).*it is not clear which export to use\. Set "export" to one of: .*BannerPlugin, .*DefinePlugin/);
      });
    });

    it('says when it has no such file, and when Heft cannot find it', async () => {
      await withWebpack([{ package: 'webpack/lib/Nothing' }], {}, async ({ failure }) => {
        expect(await failure()).toMatch(/\(webpack\/lib\/Nothing\).*the webpack of this build does not have it\. Correct "package"\.$/);
      });
      await withWebpack(
        [{ package: 'webpack', export: 'BannerPlugin' }],
        {},
        async ({ failure }) => expect(await failure()).toMatch(/Heft cannot find the webpack of this build\. Remove this entry, build once, and install the version in "Using Webpack version …"/),
        { webpackFolder: null }
      );
    });
  });

  describe('fails the webpack task, and says how to fix it, when', () => {
    const cases: [string, object, Record<string, string>, RegExp][] = [
      ['the package is not installed', { package: '@scope/demo/file' }, {}, /it cannot be found in this project\. Run "npm install --save-dev @scope\/demo", or correct "package"\.$/],
      [
        'the package does not offer the file',
        { package: 'demo/file' },
        esm('demo', ''),
        /it is installed, but Node\.js cannot find what to load\. Correct "package"\. The error was: .*'\.\/file'/
      ],
      [
        'the package needs one that is not installed',
        {},
        cjs('demo', 'require("missing-peer");'),
        /it is installed, but cannot be loaded\. Check that the packages it needs are installed.*\. The error was: Cannot find module 'missing-peer'\.$/
      ],
      ['the package cannot be loaded', {}, esm('demo', 'throw undefined;'), /it is installed, but cannot be loaded\. .* The error was: undefined\.$/],
      [
        'the export does not exist',
        { export: 'Dmeo' },
        cjs('demo', `${writer('Demo')}module.exports = { Demo, start() {} };`),
        /it has no export "Dmeo"\. Its webpack plugins are: Demo\. Correct "export"\.$/
      ],
      ['the export exists only on every object', { export: 'constructor' }, cjs('demo', 'module.exports = { start() {} };'), /it has no export "constructor"\. Its exports are: start\. /],
      [
        'the export is not a function',
        { export: 'version' },
        cjs('demo', `${writer('Demo')}module.exports = { Demo, version: '1' };`),
        /its export "version" is not a class or a function, .*Its webpack plugins are: Demo\. Correct "export"\.$/
      ],
      [
        'the export cannot be read',
        { export: 'broken' },
        cjs('demo', `${writer('Demo')}module.exports = { Demo, get broken() { throw new Error('gone'); } };`),
        /its export "broken" cannot be read\. Its webpack plugins are: Demo\. Correct "export"\. The error was: gone\.$/
      ],
      [
        'a function returns something else',
        { export: 'start' },
        cjs('demo', 'module.exports = { start: () => {} };'),
        /what it creates has no "apply" method\. Set "export"/
      ],
      [
        'a function returns a promise that fails',
        { export: 'start' },
        cjs('demo', 'module.exports = { start: async () => { throw new Error("later"); } };'),
        /what it creates has no "apply" method\. Set "export"/
      ],
      [
        'an arrow function throws',
        {},
        cjs('demo', 'module.exports = () => { throw new Error("Needs a file."); };'),
        /it could not be created\. Correct "options"\. The error was: Needs a file\.$/
      ],
      [
        'there are functions and no default export, without calling one',
        {},
        cjs('demo', 'const called = () => { throw new Error("called"); }; module.exports = { a: called, b: called };'),
        /it has no webpack plugin\. Its exports are: a, b\. /
      ],
      [
        'there are several plugins next to a default export, without calling it',
        {},
        cjs('demo', 'module.exports = Object.assign(() => { throw new Error("called"); }, { B: class { apply() {} }, A: class { apply() {} } });'),
        /it is not clear which export to use\. Set "export" to one of: A, B\.$/
      ],
      [
        'the package is installed, and does not have the file',
        { package: 'demo/dist/nope' },
        cjs('demo', ''),
        /: it is installed, but the package demo has no file "dist\/nope"\. Correct "package"\.$/
      ],
      [
        'the package is installed, and its main file is missing',
        {},
        { 'node_modules/demo/package.json': '{ "name": "demo", "main": "gone.js" }' },
        /: it is installed, but the file that it should load is missing\. Install it again, or correct "package"\.$/
      ],
      [
        'the package needs webpack, which pnpm does not let it find',
        {},
        cjs('demo', 'require("webpack");'),
        new RegExp(`The error was: Cannot find module 'webpack'\\. Run "npm install --save-dev --save-exact webpack@${WEBPACK_VERSION}", which is the webpack of this build\\.$`)
      ],
      [
        'the package needs a file that this version of webpack does not have',
        {},
        { ...cjs('demo', 'require("webpack/lib/node/Gone");'), ...cjs('webpack', '') },
        new RegExp(`Cannot find module 'webpack/lib/node/Gone'\\. This version of demo does not support webpack ${WEBPACK_VERSION}, .* Install another version of demo\\.$`)
      ],
      [
        'a function returns a function, which inherits an apply method',
        {},
        cjs('demo', 'module.exports = function externals() { return () => {}; };'),
        /what it creates has no "apply" method\. Set "export"/
      ],
      [
        'an ESM-only package needs webpack',
        {},
        esm('demo', 'import "webpack";'),
        new RegExp(`Cannot find package 'webpack'.* Run "npm install --save-dev --save-exact webpack@${WEBPACK_VERSION}"`)
      ],
      [
        'there are several plugins and no export is given',
        {},
        cjs('demo', 'module.exports = { B: class { apply() {} }, A: class { apply() {} }, Other: class {} };'),
        /it is not clear which export to use\. Set "export" to one of: A, B\.$/
      ],
      ['there is no plugin', {}, cjs('demo', 'exports.__proto__ = null; exports.start = () => {}; exports.version = "1";'), /it has no webpack plugin\. Its exports are: start, version\. /],
      ['the class is not a plugin', {}, cjs('demo', 'module.exports = class {};'), /what it creates has no "apply" method\. Set "export"/],
      ['the constructor throws', {}, cjs('demo', 'module.exports = class { constructor() { throw new Error("Needs a file."); } apply() {} };'), /it could not be created\. Correct "options"\. The error was: Needs a file\.$/]
    ];
    it.each(cases)('%s', async (_name, entry, files, message) => {
      const added = { package: 'demo', ...entry };
      await withWebpack([added], files, async ({ heft, failure }) => {
        const text = await failure();
        expect(text).toMatch(/^Could not add "plugins\[0\]" \((demo|@scope)[^)]*\) in config\/heft\.json: /);
        expect(text).toMatch(message);
        expect(heft.lines).toEqual([]);
      });
    });
  });

  it('names every entry that fails, and changes no config', async () => {
    const files = cjs('demo', `${writer('Demo')}module.exports = Demo;`);
    await withWebpack([{ package: 'missing-a' }, { package: 'demo' }, { package: 'missing-b' }], files, async ({ accessor, failure }) => {
      let config: any; // reason: a test config
      accessor.hooks.onConfigure.tap({ name: 'first', stage: -1 }, (value) => (config = value));
      expect((await failure()).split('\n')).toEqual([
        expect.stringMatching(/^Could not add "plugins\[0\]" \(missing-a\)/),
        expect.stringMatching(/^Could not add "plugins\[2\]" \(missing-b\)/)
      ]);
      expect(config.plugins).toBeUndefined();
    });
  });

  it('never shows the values of options', async () => {
    const files = cjs('demo', `${writer('Demo')}module.exports = class extends Demo {
      constructor(options) { super(options); if (options.fail) throw new Error('Bad token ' + options.auth.token); }
    };`);
    const options = { auth: { token: 'private-value' } };
    await withWebpack([{ package: 'demo', options }], files, async ({ heft, build }) => {
      await build();
      expect(heft.lines).toEqual(['Added 1 webpack plugin: demo']);
    });
    await withWebpack([{ package: 'demo', options: { ...options, fail: true } }], files, async ({ failure }) => {
      expect(await failure()).toMatch(/it could not be created\. .* The error was: Bad token \[hidden\]\.$/);
    });
  });

  it('says once which option to set, and lets the build pass', async () => {
    for (const options of [undefined, {}, { plugins: [] }]) {
      await withFakeHeft(await newPlugin(), options, {}, async (heft) => {
        await heft.run();
        expect(heft.errors).toEqual([]);
        expect(heft.lines).toEqual([expect.stringContaining('"plugins" option')]);
        // watch mode runs it again
        await heft.run();
        expect(heft.lines).toEqual([]);
      });
    }
  });

  it('says that there is no webpack task, and lets the build pass', async () => {
    await withFakeHeft(await newPlugin(), { plugins: [{ package: 'demo' }] }, {}, async (heft) => {
      await heft.run();
      expect(heft.errors).toEqual([]);
      expect(heft.lines).toEqual([expect.stringContaining('no webpack task')]);
    });
  });
});
