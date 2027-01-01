import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import * as path from 'node:path';
import { TraceMap, originalPositionFor } from '@jridgewell/trace-mapping';
import type { HeftConfiguration, IHeftTaskSession } from '@rushstack/heft';
import type { IWebpackPluginAccessor } from '@rushstack/heft-webpack5-plugin';
import { withFakeHeft, type IFakeHeft } from './fakeHeft.spec.util.js';
import { checkPackage, createPackage, readPackage } from './package.spec.util.js';
import SourceMapsPlugin, { type ISourceMapsPluginOptions } from './SourceMapsPlugin.js';

const load = createRequire(import.meta.url);
const WEBPACK = '@rushstack/heft-webpack5-plugin/webpack5-plugin';
const SPFX = '@microsoft/spfx-heft-plugins/spfx-webpack-configuration-plugin';
const URL = 'https://maps.example.com/one/';

interface IWebpackTask {
  accessor: IWebpackPluginAccessor;
  apply(session: IHeftTaskSession, configuration: HeftConfiguration, options?: object): void;
}

interface IProject {
  heft: IFakeHeft;
  errors: string[];
  properties: { buildSourceMaps?: boolean };
  /** Runs the real webpack task, and then this plugin's task. */
  build(): Promise<void>;
  /** The names in dist. */
  written(): string[];
  read(name: string): string;
}

interface ISetup {
  options?: ISourceMapsPluginOptions;
  production?: boolean;
  serve?: boolean;
  /** What SPFx's plugin gives access to. */
  spfx?: object;
}

const SOURCE = 'export function greet(name) {\n  return "hello " + name;\n}\n\nconsole.log(greet(window.userName));\n';

// As SPFx: a hash in production, and `devtool` decided by the switch.
const config = (devtool: string): Record<string, string> => ({
  'src/index.js': SOURCE,
  'webpack.config.js': `module.exports = ({ production }) => ({
    mode: production ? 'production' : 'development',
    context: __dirname,
    entry: { app: './src/index.js' },
    devtool: ${devtool},
    output: { path: __dirname + '/dist', filename: production ? '[name]_[contenthash].js' : '[name].js' }
  });\n`
});
const PROJECT = config("production ? 'hidden-source-map' : 'source-map'");

/** A project with Microsoft's own webpack task, and this plugin. */
async function withWebpack(
  files: Record<string, string>,
  use: (project: IProject) => Promise<void>,
  { options, production = true, serve = false, spfx }: ISetup = {}
): Promise<void> {
  const Webpack5Plugin = load('@rushstack/heft-webpack5-plugin/lib/Webpack5Plugin').default as new () => IWebpackTask;
  const task = new Webpack5Plugin();
  let run: (() => Promise<void>) | undefined;
  const errors: string[] = [];
  const quiet = (): void => {};
  const session = {
    parameters: { production, watch: false, getFlagParameter: () => ({ value: false }) },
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
  const properties = {};
  const accessors = {
    [SPFX]: spfx ?? { properties },
    get [WEBPACK](): object {
      // The real hooks. Only the dev server itself is left out.
      return { hooks: task.accessor.hooks, parameters: { isServeMode: serve } };
    }
  };
  await withFakeHeft(
    new SourceMapsPlugin(),
    options,
    files,
    async (heft) => {
      const configuration = {
        buildFolderPath: heft.root,
        rigPackageResolver: { resolvePackageAsync: async () => load.resolve('webpack') }
      } as unknown as HeftConfiguration;
      task.apply(session, configuration);
      const dist = path.join(heft.root, 'dist');
      const lines: string[] = [];
      await use({
        heft,
        errors,
        properties,
        build: async () => {
          await run?.();
          lines.push(...heft.lines);
          await heft.run();
          heft.lines.unshift(...lines);
        },
        written: () => (existsSync(dist) ? readdirSync(dist).sort() : []),
        read: (name) => readFileSync(path.join(dist, name), 'utf-8')
      });
    },
    { accessors, production }
  );
}

/** Finds `text` in the bundle, and returns the line of the source it came from. */
function sourceLine(bundle: string, map: string, text: string): string | undefined {
  const lines = bundle.split('\n');
  const line = lines.findIndex((one) => one.includes(text));
  const trace = new TraceMap(map);
  const at = originalPositionFor(trace, { line: line + 1, column: lines[line]!.indexOf(text) });
  if (at.source === null) return undefined;
  return trace.sourcesContent?.[trace.resolvedSources.indexOf(at.source)]?.split('\n')[at.line - 1];
}

describe('SourceMapsPlugin in the phase that runs webpack', () => {
  it('turns on the maps of SPFx, and does not point to them', async () => {
    await withWebpack(PROJECT, async ({ heft, build, written, read, errors, properties }) => {
      expect(properties).toEqual({ buildSourceMaps: true });
      await build();
      expect(errors).toEqual([]);
      const [bundle, map] = written();
      expect(map).toBe(`${bundle}.map`);
      expect(bundle).toMatch(/^app_\w+\.js$/);
      expect(read(bundle!)).not.toContain('sourceMappingURL');
      expect(sourceLine(read(bundle!), read(map!), '"hello "')).toBe('  return "hello " + name;');
      expect(heft.lines).toEqual(['Created source maps in dist: 1. The bundles do not point to them.']);
    });
  });

  it('points to the maps in the folder, and keeps positions right', async () => {
    await withWebpack(
      PROJECT,
      async ({ heft, build, written, read }) => {
        await build();
        const [bundle, map] = written();
        expect(read(bundle!).split('\n').at(-1)).toBe(`//# sourceMappingURL=${URL}${bundle}.map`);
        expect(sourceLine(read(bundle!), read(map!), 'userName')).toBe('console.log(greet(window.userName));');
        expect(heft.lines).toEqual([`Created source maps in dist: 1. The bundles point to ${URL}. Publish the .map files there.`]);
      },
      { options: { sourceMappingUrl: URL.slice(0, -1) } }
    );
  });

  it('replaces the comment of a project that set another devtool', async () => {
    await withWebpack(
      config("'source-map'"),
      async ({ build, written, read }) => {
        await build();
        const [bundle] = written();
        expect(read(bundle!).match(/sourceMappingURL=.*/g)).toEqual([`sourceMappingURL=${URL}${bundle}.map`]);
      },
      { options: { sourceMappingUrl: URL } }
    );
  });

  it('points to the map next to the bundle when the build serves', async () => {
    await withWebpack(
      PROJECT,
      async ({ heft, build, written, read }) => {
        await build();
        const [bundle] = written();
        expect(read(bundle!)).toMatch(new RegExp(`//# sourceMappingURL=${bundle}\\.map$`));
        expect(heft.lines).toEqual(['Created source maps in dist: 1. The bundles point to the maps next to them.']);
      },
      { options: { sourceMappingUrl: URL }, serve: true }
    );
  });

  it('changes nothing in a development build', async () => {
    await withWebpack(
      PROJECT,
      async ({ heft, build, written, read, properties }) => {
        await build();
        expect(properties).toEqual({});
        expect(written()).toEqual(['app.js', 'app.js.map']);
        expect(read('app.js').match(/sourceMappingURL=.*/g)).toEqual(['sourceMappingURL=app.js.map']);
        expect(heft.lines).toEqual(['Changed nothing: SPFx creates source maps in development builds.']);
      },
      { options: { sourceMappingUrl: URL }, production: false }
    );
  });

  it('works on every config in a list', async () => {
    const one = (name: string): string =>
      `{ mode: 'production', context: __dirname, entry: './src/index.js', devtool: 'hidden-source-map', plugins,
         output: { path: __dirname + '/dist', filename: '${name}.js' } }`;
    const files = {
      'src/index.js': SOURCE,
      'webpack.config.js': `const plugins = [];\nmodule.exports = [${one('a')}, ${one('b')}];\n`
    };
    await withWebpack(
      files,
      async ({ build, read, errors }) => {
        await build();
        expect(errors).toEqual([]);
        for (const name of ['a', 'b']) {
          expect(read(`${name}.js`).match(/sourceMappingURL=.*/g)).toEqual([`sourceMappingURL=${URL}${name}.js.map`]);
        }
      },
      { options: { sourceMappingUrl: URL } }
    );
  });

  it('changes the comment of a bundle that an earlier build wrote', async () => {
    // Webpack does not write a file again when its name has a hash. Here, the
    // hash would depend on the temporary folder, so the name has none.
    const immutable = `plugins: [{ apply: (compiler) => compiler.hooks.thisCompilation.tap('hash', (compilation) =>
      compilation.hooks.processAssets.tap({ name: 'hash', stage: -2000 }, () =>
        compilation.updateAsset('app.js', (source) => source, { immutable: true }))) }], entry`;
    const project = {
      ...PROJECT,
      'webpack.config.js': PROJECT['webpack.config.js']!.replace('entry', immutable).replace('[name]_[contenthash].js', '[name].js')
    };
    let dist: Record<string, string> = {};
    const setups: [ISourceMapsPluginOptions, string | undefined][] = [
      [{ sourceMappingUrl: URL }, URL],
      [{}, undefined],
      [{ sourceMappingUrl: 'https://other.example.com' }, 'https://other.example.com/']
    ];
    for (const [options, url] of setups) {
      await withWebpack(
        { ...project, ...dist },
        async ({ heft, build, written, read }) => {
          await build();
          const [bundle] = written();
          expect(written()).toEqual([bundle, `${bundle}.map`]);
          expect(read(bundle!).match(/sourceMappingURL=.*/g)).toEqual(url ? [`sourceMappingURL=${url}${bundle}.map`] : null);
          expect(heft.lines[0]).toContain(url ? `The bundles point to ${url}.` : 'The bundles do not point to them.');
          dist = Object.fromEntries(written().map((name) => [`dist/${name}`, read(name)]));
        },
        { options }
      );
    }
  });

  it('says that the bundles point to the maps when the project makes them', async () => {
    await withWebpack(config("'source-map'"), async ({ heft, build, written, read }) => {
      await build();
      expect(read(written()[0]!)).toContain('sourceMappingURL=app_');
      expect(heft.lines).toEqual([
        'Created source maps in dist: 1. The bundles point to the maps next to them, because webpack\'s "devtool" setting is "source-map". SPFx does not deploy the maps.'
      ]);
    });
  });

  it.each(['inline-source-map', 'inline-cheap-module-source-map', 'eval-source-map', 'eval-cheap-source-map'])(
    'fails and writes nothing when the maps are in the bundles (%s)',
    async (devtool) => {
      const files = config(`'${devtool}'`);
      files['webpack.config.js'] = files['webpack.config.js']!.replace('entry', 'optimization: { emitOnErrors: true }, entry');
      for (const options of [undefined, { sourceMappingUrl: URL }]) {
        await withWebpack(
          files,
          async ({ heft, build, written, errors }) => {
            await build();
            expect(errors).toHaveLength(1);
            expect(errors[0]).toMatch(/^These bundles contain their source map, .*: app_\w+\.js\. They were not written\./);
            expect(errors[0]).toContain(`The cause is webpack's "devtool" setting, "${devtool}".`);
            expect(errors[0]).toContain('build again with --clean');
            expect(written()).toEqual([]);
            expect(heft.lines).toEqual([]);
          },
          { options }
        );
      }
    }
  );

  // Adds a plugin that the project has in its own webpack files.
  const withPlugin = (devtool: string, plugin: string): Record<string, string> => {
    const files = config(devtool);
    files['webpack.config.js'] = files['webpack.config.js']!.replace('entry', `plugins: [${plugin}], entry`);
    return files;
  };
  const DATA = `data:application/json;base64,${'eyJ2'.repeat(20)}`;

  it('ignores and keeps a file that the project only copies', async () => {
    const copied = `v();\n//# sourceMappingURL=${DATA}`;
    const copy = `{ apply: (compiler) => compiler.hooks.thisCompilation.tap('copy', (compilation) =>
      compilation.hooks.processAssets.tap({ name: 'copy', stage: -2000 }, () =>
        compilation.emitAsset('worker_vendor.js', new compiler.webpack.sources.RawSource(${JSON.stringify(copied)}),
          { copied: true, minimized: true, related: { sourceMap: 'vendor.map' } }))) }`;
    for (const options of [undefined, { sourceMappingUrl: URL }]) {
      await withWebpack(
        withPlugin("'hidden-source-map'", copy),
        async ({ heft, build, read, errors }) => {
          await build();
          expect(errors).toEqual([]);
          expect(read('worker_vendor.js')).toBe(copied);
          expect(heft.lines).toEqual([
            options
              ? `Created source maps in dist: 1. The bundles point to ${URL}. Publish the .map files there.`
              : 'Created source maps in dist: 1. The bundles do not point to them.'
          ]);
        },
        { options }
      );
    }
  });

  it('refuses a map in a bundle that a loader builds in a compiler of its own', async () => {
    const child = `{ apply: (compiler) => compiler.hooks.make.tapPromise('child', (compilation) => new Promise((resolve, reject) => {
      const one = compilation.createChildCompiler('child', { filename: 'worker.js' }, [
        new compiler.webpack.EntryPlugin(__dirname, './src/index.js', 'worker')
      ]);
      one.runAsChild((error) => (error ? reject(error) : resolve()));
    })) }`;
    await withWebpack(withPlugin("'inline-source-map'", child), async ({ build, errors, written }) => {
      await build();
      expect(errors.join()).toMatch(/^These bundles contain their source map, .*: .*\bworker\.js\b.*\. They were not written\./);
      expect(written()).toEqual([]);
    });
  });

  it('does not blame a "devtool" that is not the cause', async () => {
    const plugin = 'new (require(' + JSON.stringify(load.resolve('webpack')) + ').SourceMapDevToolPlugin)';
    await withWebpack(withPlugin("'hidden-source-map'", `${plugin}({})`), async ({ build, errors, written }) => {
      await build();
      expect(errors).toHaveLength(1);
      expect(errors[0]).toContain('The cause is a webpack plugin, such as SourceMapDevToolPlugin.');
      expect(errors[0]).not.toContain('devtool');
      expect(written()).toEqual([]);
    });
    await withWebpack(withPlugin('false', `${plugin}({ filename: '[file].map' })`), async ({ heft, build }) => {
      await build();
      expect(heft.lines).toEqual([
        'Created source maps in dist: 1. The bundles point to the maps next to them, because a webpack plugin adds that ' +
          'comment. SPFx does not deploy the maps.'
      ]);
    });
  });

  describe('with css-loader, which writes its maps as objects', () => {
    const css = JSON.stringify({ loader: load.resolve('css-loader') });
    const sass = JSON.stringify({ loader: load.resolve('sass-loader'), options: { implementation: load.resolve('sass') } });
    const OWN = '/* only-in-the-map */\n.own { color: red; }\n';
    const CREATED = 'Created source maps in dist: 1. The bundles do not point to them.';
    const IS_IN = /^These bundles contain the source map of a module, .*: app_\w+\.js\. They were not written\. .*css-loader.*"sourceMap": false.* load it at run time instead\./;
    const IS_LIBRARY = /^These bundles contain a source map of a library, .*: app_\w+\.js\./;
    const show = (from: string): string => `import * as all from ${JSON.stringify(from)};\nconsole.log(all);\n`;
    const project = (index: string, files: Record<string, string>, use: string[] = [css], more: string = ''): Record<string, string> => {
      const all = { ...PROJECT, ...files, 'src/index.js': index };
      const rules = `module: { rules: [{ test: /\\.s?css$/, use: [${use.join()}] }] }, ${more} entry`;
      return { ...all, 'webpack.config.js': PROJECT['webpack.config.js']!.replace('entry', rules) };
    };
    const refuses = (files: Record<string, string>, setup?: ISetup): Promise<void> =>
      withWebpack(files, async ({ heft, build, written, errors }) => {
        await build();
        expect(errors).toEqual([expect.stringMatching(IS_IN)]);
        expect(written()).toEqual([]);
        expect(heft.lines).toEqual([]);
      }, setup);
    const passes = (files: Record<string, string>, ...lines: unknown[]): Promise<void> =>
      withWebpack(files, async ({ heft, build, written, errors }) => {
        await build();
        expect(errors).toEqual([]);
        expect(written()).toHaveLength(2);
        expect(heft.lines).toEqual([...lines, CREATED]);
      });

    for (const minimize of [true, false]) {
      const more = `optimization: { minimize: ${minimize}, emitOnErrors: true },`;
      const kind = minimize ? 'minified' : 'not minified';
      it(`refuses the project's own style sheet, ${kind}`, () => refuses(project(show('./own.css'), { 'src/own.css': OWN }, [css], more)));
      it(`refuses it behind Sass, ${kind}`, () =>
        refuses(project(show('./own.scss'), { 'src/own.scss': '$c: red;\n.own { .in { color: $c; } }\n' }, [css, sass], more)));
      it(`warns for the style sheet of a library, ${kind}`, () =>
        passes(project(show('lib/own.css'), { 'node_modules/lib/own.css': OWN }, [css], more), expect.stringMatching(IS_LIBRARY)));
      it(`says nothing about libraries that handle maps, ${kind}`, () =>
        passes(
          project(
            ['source-map', 'css-loader/dist/runtime/api', 'css-loader/dist/runtime/sourceMaps']
              .map((name, index) => `import * as m${index} from ${JSON.stringify(load.resolve(name))};\nconsole.log(m${index});`)
              .join('\n'),
            {},
            [css],
            `${more} resolve: { fallback: { fs: false, path: false, url: false } },`
          )
        ));
    }

    it('refuses it with sourceMappingUrl, and on the dev server, which writes to the same folders', async () => {
      const files = project(show('./own.css'), { 'src/own.css': OWN });
      await refuses(files, { options: { sourceMappingUrl: URL } });
      await refuses(files, { serve: true });
    });

    it('refuses it next to the style sheet of a library', () =>
      refuses(project(`${show('./own.css')}import * as b from 'lib/own.css'; console.log(b);`, { 'src/own.css': OWN, 'node_modules/lib/own.css': OWN })));

    it('refuses a map that the project imports as a file', () => {
      const map = JSON.stringify({ version: 3, sources: ['src/own.ts'], names: [], mappings: 'AAAA', sourcesContent: [OWN] });
      return refuses(project(show('./map.json'), { 'src/map.json': map }));
    });

    it('warns for a library that was built with such a map', () => {
      const map = JSON.stringify({ version: 3, sources: ['webpack://./src/own.css'], names: [], mappings: 'AAAA', sourcesContent: [OWN] });
      return passes(project(show('lib'), { 'node_modules/lib/index.js': `export const list = ["a", ${map}];` }), expect.stringMatching(IS_LIBRARY));
    });

    it('passes with "sourceMap": false', () =>
      passes(project(show('./own.css'), { 'src/own.css': OWN }, [JSON.stringify({ loader: load.resolve('css-loader'), options: { sourceMap: false } })])));

    it('leaves it in a development build', () =>
      withWebpack(project(show('./own.css'), { 'src/own.css': OWN }), async ({ heft, build, read, errors }) => {
        await build();
        expect(errors).toEqual([]);
        expect(read('app.js')).toContain('only-in-the-map');
        expect(heft.lines).toEqual(['Changed nothing: SPFx creates source maps in development builds.']);
      }, { production: false }));
  });

  it('says what "eval" puts in the bundles', async () => {
    await withWebpack(config("'eval'"), async ({ heft, build, errors }) => {
      await build();
      expect(errors).toEqual([]);
      expect(heft.lines).toEqual([
        expect.stringMatching(/^Webpack created no source maps\. .* The bundles contain the compiled code with its comments, not minified\./)
      ]);
    });
  });

  it('leaves the maps in the bundles of a development build', async () => {
    await withWebpack(
      config("'inline-source-map'"),
      async ({ heft, build, read, errors }) => {
        await build();
        expect(errors).toEqual([]);
        expect(read('app.js')).toContain('sourceMappingURL=data:');
        expect(heft.lines).toEqual(['Changed nothing: SPFx creates source maps in development builds.']);
      },
      { production: false }
    );
  });

  it('names the version of SPFx as a cause when it has no such switch', async () => {
    for (const spfx of [{}, { properties: undefined }]) {
      await withWebpack(
        config('undefined'),
        async ({ heft, build }) => {
          await build();
          expect(heft.lines).toEqual([expect.stringMatching(/^Webpack created no source maps\..* this version of SPFx is not supported/)]);
        },
        { spfx }
      );
    }
  });

  it('says so when the project turned the maps off', async () => {
    await withWebpack(config('false'), async ({ heft, build }) => {
      await build();
      expect(heft.lines).toEqual([expect.stringMatching(/^Webpack created no source maps\. Its "devtool" setting is false\./)]);
    });
  });

  it('says nothing about maps when webpack fails', async () => {
    await withWebpack({ ...PROJECT, 'src/index.js': 'import "./missing.js";' }, async ({ heft, build, errors }) => {
      await build();
      expect(errors.join()).toContain('missing.js');
      expect(heft.lines).toEqual([]);
    });
  });

  it('says what it created when another plugin fails the finished build', async () => {
    const other = `plugins: [{ apply: (compiler) => compiler.hooks.done.tap('other', (stats) => {
      stats.compilation.errors.push(new Error('too large'));
    }) }], entry`;
    const files = { ...PROJECT, 'webpack.config.js': PROJECT['webpack.config.js']!.replace('entry', other) };
    await withWebpack(files, async ({ heft, build, errors }) => {
      await build();
      expect(errors.join()).toContain('too large');
      expect(heft.lines).toEqual(['Created source maps in dist: 1. The bundles do not point to them.']);
    });
  });

  it('fails on a wrong address, also in a development build', async () => {
    for (const production of [true, false]) {
      await withWebpack(
        PROJECT,
        async ({ build }) => {
          await expect(build()).rejects.toThrow('The "sourceMappingUrl" option is not a full address');
        },
        { options: { sourceMappingUrl: 'maps' }, production }
      );
    }
  });

  it('fails when includeInPackage is set in this phase', async () => {
    await withWebpack(
      PROJECT,
      async ({ build }) => {
        await expect(build()).rejects.toThrow('The "includeInPackage" option does nothing in the phase that runs webpack');
      },
      { options: { includeInPackage: true } }
    );
  });
});

describe('SourceMapsPlugin in the package-solution phase', () => {
  const FILE = 'sharepoint/solution/one.sppkg';
  const FILES = {
    'config/package-solution.json': JSON.stringify({ paths: { zippedPackage: 'solution/one.sppkg' } }),
    'dist/a_1.js.map': '{"version":3}'
  };
  const ON = { includeInPackage: true };

  async function writePackage(heft: IFakeHeft, assets: Record<string, string>): Promise<string> {
    const file = path.join(heft.root, FILE);
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, await createPackage(assets));
    return file;
  }

  it('adds the maps from dist to the package', async () => {
    await withFakeHeft(new SourceMapsPlugin(), ON, FILES, async (heft) => {
      const file = await writePackage(heft, { 'a_1.js': 'a();', 'strings_2.js': 's();' });
      await heft.run();
      const files = await readPackage(readFileSync(file));
      expect(checkPackage(files)).toEqual([]);
      expect(files['ClientSideAssets/a_1.js.map']).toBe('{"version":3}');
      expect(heft.lines).toEqual([
        `Added source maps to ${FILE}: a_1.js.map. Everyone who can load the bundles can read the source code.`,
        'Files without a source map: strings_2.js. This is normal for files with localized strings. If a bundle with code is in ' +
          'the list, run "heft build --clean --production", with this plugin in the "build" phase, and package again.'
      ]);
      expect(readdirSync(path.dirname(file))).toEqual(['one.sppkg']);
    }, { production: true });
  });

  it('fails when there are no maps, and leaves the package alone', async () => {
    const files = { 'config/package-solution.json': FILES['config/package-solution.json'] };
    await withFakeHeft(new SourceMapsPlugin(), ON, files, async (heft) => {
      const file = await writePackage(heft, { 'a_1.js': 'a();' });
      const before = readFileSync(file);
      await expect(heft.run()).rejects.toThrow(
        'The "includeInPackage" option is on, and there are no source maps. dist has no .map file for a_1.js.'
      );
      await expect(heft.run()).rejects.toThrow('this version of SPFx is not supported');
      expect(readFileSync(file).equals(before)).toBe(true);
    }, { production: true });
  });

  it('fails when the package has no bundles', async () => {
    await withFakeHeft(new SourceMapsPlugin(), ON, FILES, async (heft) => {
      await writePackage(heft, { 'logo.png': 'png' });
      await expect(heft.run()).rejects.toThrow('Set "includeClientSideAssets" to true');
    }, { production: true });
  });

  it('fails when SPFx did not write the package in this run', async () => {
    const message = `SPFx did not write ${FILE} before this task ran`;
    await withFakeHeft(new SourceMapsPlugin(), ON, FILES, async (heft) => {
      await expect(heft.run()).rejects.toThrow(message);
    }, { production: true });
    // From the build just before this one.
    const old = 'an older package';
    await withFakeHeft(new SourceMapsPlugin(), ON, { ...FILES, [FILE]: old }, async (heft) => {
      await expect(heft.run()).rejects.toThrow(message);
      const file = await writePackage(heft, { 'a_1.js': 'a();' });
      await heft.run();
      expect(checkPackage(await readPackage(readFileSync(file)))).toEqual([]);
    }, { production: true });
  });

  it('keeps the package of SPFx when it cannot write the new one', async () => {
    await withFakeHeft(new SourceMapsPlugin(), ON, FILES, async (heft) => {
      const file = await writePackage(heft, { 'a_1.js': 'a();' });
      const before = readFileSync(file);
      mkdirSync(`${file}.tmp`);
      await expect(heft.run()).rejects.toThrow(`Could not write ${FILE}: `);
      expect(readFileSync(file).equals(before)).toBe(true);
    }, { production: true });
  });

  it('fails on a package that it cannot read, and names it', async () => {
    await withFakeHeft(new SourceMapsPlugin(), ON, { ...FILES, [FILE]: 'text' }, async (heft) => {
      heft.write(FILE, 'other text');
      await expect(heft.run()).rejects.toThrow(`Could not add the source maps to ${FILE}: `);
    }, { production: true });
  });

  it('passes without --production, because SPFx then packs no bundles', async () => {
    await withFakeHeft(new SourceMapsPlugin(), ON, FILES, async (heft) => {
      await heft.run();
      expect(heft.lines).toEqual(['Added no source maps: SPFx packs the bundles only with --production.']);
    });
  });

  it('does nothing until the option is on', async () => {
    await withFakeHeft(new SourceMapsPlugin(), undefined, FILES, async (heft) => {
      await heft.run();
      expect(heft.lines).toEqual([expect.stringContaining('the "includeInPackage" option is off')]);
    }, { production: true });
  });

  it('fails when sourceMappingUrl is set in this phase', async () => {
    await withFakeHeft(new SourceMapsPlugin(), { sourceMappingUrl: URL }, FILES, async (heft) => {
      await expect(heft.run()).rejects.toThrow('The "sourceMappingUrl" option does nothing in a phase without webpack');
    }, { production: true });
  });
});
