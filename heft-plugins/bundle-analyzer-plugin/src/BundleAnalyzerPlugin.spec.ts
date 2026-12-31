import { ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import net from 'node:net';
import * as path from 'node:path';
import BundleAnalyzerPlugin from './BundleAnalyzerPlugin.js';
import { withFakeHeft } from './fakeHeft.spec.util.js';
import { withWebpack } from './webpackTask.spec.util.js';

const FOLDER = 'temp/bundle-analyzer';
const REPORT = `${FOLDER}/report.html`;

const SOURCES = {
  'src/a.js': 'import { shared } from "./shared.js";\nconsole.log("a", shared);\n',
  'src/b.js': 'import { shared } from "./shared.js";\nconsole.log("b", shared);\n',
  'src/shared.js': 'export const shared = "shared text";\n'
};
// Modules stay apart, so that a report names each file.
const COMMON = 'mode: production ? "production" : "development", context: __dirname, optimization: { concatenateModules: false }';
const PROJECT = {
  ...SOURCES,
  'webpack.config.js': `module.exports = ({ production }) => ({ ${COMMON},
    entry: { a: './src/a.js', b: './src/b.js' }, output: { path: __dirname + '/dist' } });\n`
};
const BOTH = {
  'a.js': ['./src/a.js', './src/shared.js'],
  'b.js': ['./src/b.js', './src/shared.js']
};

/** A project with a list of configs, each with its own plugins and output. */
function listProject(...configs: string[]): Record<string, string> {
  const items = configs.map((config, index) => `{ ${COMMON}, output: { path: __dirname + '/dist/${index}' }, ${config} }`);
  return { ...SOURCES, 'webpack.config.js': `const plugins = [];\nmodule.exports = ({ production }) => [${items.join(',\n')}];\n` };
}

// Stops every server and program in this file from starting, and counts them.
// exec, execFile, fork and spawn all end in ChildProcess.spawn, and every kind
// of server in net.Server.listen. The real ones never come back: a build that
// goes on after its test timed out could then still open a browser.
const starts = { servers: 0, programs: 0 };
net.Server.prototype.listen = function (this: net.Server) {
  // It never says that it listens, so nothing that waits for that happens.
  starts.servers += 1;
  return this;
};
(ChildProcess.prototype as unknown as { spawn: () => number }).spawn = () => {
  starts.programs += 1;
  return 0;
};

describe('BundleAnalyzerPlugin', () => {
  beforeEach(() => {
    starts.servers = starts.programs = 0;
  });

  it('writes one report with every bundle of a production build', async () => {
    await withWebpack(
      PROJECT,
      async ({ heft, build, report, list, errors }) => {
        await build();
        expect(errors).toEqual([]);
        expect(heft.lines).toEqual([`Wrote ${REPORT}`]);
        expect(report(REPORT)).toEqual(BOTH);
        expect(list(FOLDER)).toEqual(['report.html']);
        expect(list('dist')).toEqual(['a.js', 'b.js']);
      },
      { production: true }
    );
  });

  it('writes a report that has the real sizes and works offline', async () => {
    await withWebpack(
      PROJECT,
      async ({ heft, build }) => {
        await build();
        const html = readFileSync(path.join(heft.root, REPORT), 'utf-8');
        const [bundle] = JSON.parse(/window\.chartData = (.*);$/m.exec(html)![1]!);
        expect(bundle.parsedSize).toBe(statSync(path.join(heft.root, 'dist', bundle.label)).size);
        expect(bundle.gzipSize).toBeGreaterThan(0);
        expect(html).toContain('window.enableWebSocket = false;');
        // everything is in the file: nothing is loaded from somewhere else
        expect(html).not.toMatch(/<script[^>]+src=/);
        expect(html).not.toMatch(/<link[^>]+href="(?!data:)/);
      },
      { production: true }
    );
  });

  it('writes nothing in a development build by default, and says why once', async () => {
    await withWebpack({ ...PROJECT, [REPORT]: 'of the production build' }, async ({ heft, build }) => {
      await build();
      expect(heft.lines).toEqual([]);
      expect(readFileSync(path.join(heft.root, REPORT), 'utf-8')).toBe('of the production build');
      await heft.run();
      expect(heft.lines).toEqual(['No report: this is a development build, and the "runIn" option is "production"']);
      await heft.run();
      expect(heft.lines).toEqual([]);
    });
  });

  it.each([
    ['development', false, true],
    ['development', true, false],
    ['all', false, true],
    ['all', true, true],
    ['none', false, false],
    ['none', true, false],
    ['production', true, true]
  ] as const)('with runIn "%s" and production %s, writes a report: %s', async (runIn, production, writes) => {
    await withWebpack(
      PROJECT,
      async ({ build, list }) => {
        await build();
        expect(list(FOLDER)).toEqual(writes ? ['report.html'] : []);
      },
      { options: { runIn }, production }
    );
  });

  it('says once that runIn is "none"', async () => {
    await withWebpack(
      PROJECT,
      async ({ heft }) => {
        await heft.run();
        expect(heft.lines).toEqual(['No report: the "runIn" option is "none"']);
        await heft.run();
        expect(heft.lines).toEqual([]);
      },
      { options: { runIn: 'none' }, production: true }
    );
  });

  it('uses outputFile', async () => {
    await withWebpack(
      PROJECT,
      async ({ build, report, list }) => {
        await build();
        expect(report('temp/other/sizes.html')).toEqual(BOTH);
        expect(list(FOLDER)).toEqual([]);
      },
      { options: { outputFile: 'temp/other/sizes.html' }, production: true }
    );
  });

  describe('with a list of webpack configs', () => {
    it('writes a report for each, also when they share a name and a list of plugins', async () => {
      const files = listProject(
        'name: "client", plugins, entry: "./src/a.js"',
        'name: "client", plugins, entry: "./src/b.js"',
        'name: "../../admin / x", plugins, entry: "./src/shared.js"',
        'entry: "./src/a.js"'
      );
      await withWebpack(
        { ...files, [REPORT]: 'of a build with one config' },
        async ({ heft, build, report, list, errors }) => {
          await build();
          expect(errors).toEqual([]);
          expect(list(FOLDER)).toEqual(['report.1-client.html', 'report.2-client.html', 'report.3-admin-x.html', 'report.4.html']);
          expect(report(`${FOLDER}/report.1-client.html`)).toEqual({ 'main.js': ['./src/a.js', './src/shared.js'] });
          expect(report(`${FOLDER}/report.2-client.html`)).toEqual({ 'main.js': ['./src/b.js', './src/shared.js'] });
          expect(heft.lines.slice().sort()).toEqual([
            `Wrote ${FOLDER}/report.1-client.html`,
            `Wrote ${FOLDER}/report.2-client.html`,
            `Wrote ${FOLDER}/report.3-admin-x.html`,
            `Wrote ${FOLDER}/report.4.html`
          ]);
        },
        { production: true }
      );
    });

    it('uses outputFile as it is when the list has one config', async () => {
      await withWebpack(
        listProject('name: "client", entry: "./src/a.js"'),
        async ({ build, list }) => {
          await build();
          expect(list(FOLDER)).toEqual(['report.html']);
        },
        { production: true }
      );
    });
  });

  it('writes to its own file next to an analyzer that the project configures', async () => {
    const own = createRequire(import.meta.url).resolve('webpack-bundle-analyzer');
    const files = {
      ...SOURCES,
      'webpack.config.js': `const { BundleAnalyzerPlugin } = require(${JSON.stringify(own)});
        module.exports = ({ production }) => ({ ${COMMON}, entry: './src/a.js', output: { path: __dirname + '/dist' },
          infrastructureLogging: { level: 'none' },
          plugins: [new BundleAnalyzerPlugin({ analyzerMode: 'json', reportFilename: 'own.json' })] });\n`
    };
    await withWebpack(
      files,
      async ({ build, list, errors }) => {
        await build();
        expect(errors).toEqual([]);
        expect(list(FOLDER)).toEqual(['report.html']);
        expect(list('dist')).toEqual(['main.js', 'own.json']);
      },
      { production: true }
    );
  });

  describe('when webpack fails', () => {
    it('leaves no report, also not the one of an earlier build', async () => {
      await withWebpack(
        { ...PROJECT, 'src/shared.js': 'import "./missing.js";\n', [REPORT]: 'old' },
        async ({ heft, build, list, errors }) => {
          await build();
          expect(errors.join()).toContain('missing.js');
          expect(list(FOLDER)).toEqual([]);
          expect(heft.lines).toEqual([`Did not write ${REPORT}: webpack has errors`]);
        },
        { production: true }
      );
    });
  });

  it('leaves no report of a development build with errors, which still writes bundles', async () => {
    await withWebpack(
      { ...PROJECT, 'src/shared.js': 'import "./missing.js";\n' },
      async ({ heft, build, list }) => {
        await build();
        expect(list('dist')).toEqual(['a.js', 'b.js']);
        expect(heft.lines).toEqual([`Did not write ${REPORT}: webpack has errors`]);
        expect(list(FOLDER)).toEqual([]);
      },
      { options: { runIn: 'all' } }
    );
  });

  it('counts the errors of a child compilation too', async () => {
    const files = {
      ...SOURCES,
      'webpack.config.js': `module.exports = ({ production }) => ({ ${COMMON}, entry: './src/a.js', output: { path: __dirname + '/dist' },
        plugins: [{ apply: (compiler) => compiler.hooks.make.tapAsync('child', (compilation, callback) => {
          const child = compilation.createChildCompiler('child', { filename: 'child.js' });
          child.hooks.afterCompile.tap('child', (own) => void own.errors.push(new Error('broken child')));
          child.runAsChild((error) => callback(error));
        }) }] });\n`
    };
    await withWebpack(
      files,
      async ({ heft, build }) => {
        await build();
        expect(heft.lines).toEqual([`Did not write ${REPORT}: webpack has errors`]);
      },
      { options: { runIn: 'all' } }
    );
  });

  describe('when another plugin adds an error after the build', () => {
    // What ADR 0012 tells plugins to do. It taps before this plugin does.
    const guard = `const guard = { apply: (compiler) => compiler.hooks.done.tap('guard', (stats) => {
      stats.compilation.errors.push(new Error('bundle too big')); }) };\n`;

    it('still writes the report', async () => {
      const files = {
        ...SOURCES,
        'webpack.config.js': `${guard}module.exports = ({ production }) => ({ ${COMMON}, entry: './src/a.js',
          output: { path: __dirname + '/dist' }, plugins: [guard] });\n`
      };
      await withWebpack(
        files,
        async ({ heft, build, report, errors }) => {
          await build();
          expect(errors).toEqual(['bundle too big']);
          expect(heft.lines).toEqual([`Wrote ${REPORT}`]);
          expect(report(REPORT)).toEqual({ 'main.js': ['./src/a.js', './src/shared.js'] });
        },
        { production: true }
      );
    });

    it('still writes the report when webpack adds the error after it wrote the bundles', async () => {
      const files = {
        ...SOURCES,
        'webpack.config.js': `module.exports = ({ production }) => ({ ${COMMON}, entry: './src/a.js',
          output: { path: __dirname + '/dist' }, performance: { hints: 'error', maxAssetSize: 1 } });\n`
      };
      await withWebpack(
        files,
        async ({ heft, build, errors }) => {
          await build();
          expect(errors.join()).toContain('size limit');
          expect(heft.lines).toEqual([`Wrote ${REPORT}`]);
        },
        { production: true }
      );
    });

    it('goes by the errors of each config in a list', async () => {
      const files = listProject('plugins: [guard], entry: "./src/a.js"', 'plugins: [guard], entry: "./src/missing.js"');
      files['webpack.config.js'] = guard + files['webpack.config.js'];
      await withWebpack(
        files,
        async ({ heft, build, list }) => {
          await build();
          expect(list(FOLDER)).toEqual(['report.1.html']);
          expect(heft.lines.slice().sort()).toEqual([
            `Did not write ${FOLDER}/report.2.html: webpack has errors`,
            `Wrote ${FOLDER}/report.1.html`
          ]);
        },
        { production: true }
      );
    });

    it('looks again in each round of watch mode', async () => {
      const files = {
        ...SOURCES,
        'webpack.config.js': `${guard}module.exports = ({ production }) => ({ ${COMMON}, entry: './src/a.js',
          output: { path: __dirname + '/dist' }, plugins: [guard] });\n`
      };
      await withWebpack(
        files,
        async ({ heft, watch }) => {
          await watch();
          expect(heft.lines).toEqual([`Wrote ${REPORT}`]);
          heft.write('src/a.js', 'import "./missing.js";\n');
          await watch();
          expect(heft.lines).toEqual([`Did not write ${REPORT}: webpack has errors`]);
          heft.write('src/a.js', 'console.log("fixed");\n');
          await watch();
          expect(heft.lines).toEqual([`Wrote ${REPORT}`]);
        },
        { options: { runIn: 'all' } }
      );
    });
  });

  describe('when it cannot write the report', () => {
    const message = /^Could not write temp\/bundle-analyzer\/report\.html: .*The "outputFile" option is "temp\/bundle-analyzer\/report\.html"/;

    it('fails before webpack runs when it cannot remove the old one', async () => {
      await withWebpack(
        { ...PROJECT, [`${REPORT}/file.txt`]: 'the report is a folder' },
        async ({ heft, build, list }) => {
          await expect(build()).rejects.toThrow(message);
          expect(list('dist')).toEqual([]);
          expect(existsSync(path.join(heft.root, REPORT, 'file.txt'))).toBe(true);
        },
        { production: true }
      );
    });

    it('fails the build when only the write fails', async () => {
      await withWebpack(
        PROJECT,
        async ({ heft, accessor, build, errors }) => {
          accessor.hooks.onAfterConfigure.tap('block', () => mkdirSync(path.join(heft.root, REPORT), { recursive: true }));
          await build();
          expect(errors).toEqual([expect.stringMatching(message)]);
          expect(heft.lines).toEqual([]);
        },
        { production: true }
      );
    });

    it('reports it in watch mode, and tries again after the next change', async () => {
      await withWebpack(
        PROJECT,
        async ({ heft, accessor, watch, report, errors }) => {
          accessor.hooks.onAfterConfigure.tap('block', () => mkdirSync(path.join(heft.root, REPORT), { recursive: true }));
          await watch();
          expect(errors).toEqual([expect.stringMatching(message)]);
          rmSync(path.join(heft.root, REPORT), { recursive: true });
          heft.write('src/a.js', 'console.log("changed");\n');
          await watch();
          expect(errors).toEqual([]);
          expect(report(REPORT)).toMatchObject({ 'a.js': ['./src/a.js'] });
        },
        { options: { runIn: 'all' } }
      );
    });
  });

  it('warns, and lets the build pass, when the analyzer cannot parse a bundle', async () => {
    const files = {
      ...SOURCES,
      'webpack.config.js': `module.exports = ({ production }) => ({ ${COMMON}, entry: './src/a.js', output: { path: __dirname + '/dist' },
        plugins: [{ apply: (compiler) => compiler.hooks.afterEmit.tap('break', () => require('fs').writeFileSync(__dirname + '/dist/main.js', '{{{')) }] });\n`
    };
    await withWebpack(
      files,
      async ({ heft, build, list, errors }) => {
        await build();
        expect(errors).toEqual([]);
        expect(heft.lines[0]).toMatch(/^Error parsing bundle asset ".*main\.js"/);
        expect(heft.lines.at(-1)).toBe(`Wrote ${REPORT}`);
        expect(list(FOLDER)).toEqual(['report.html']);
      },
      { production: true }
    );
  });

  it('warns, and lets the build pass, when the analyzer makes no report', async () => {
    const files = {
      ...SOURCES,
      'webpack.config.js': `module.exports = ({ production }) => ({ ${COMMON}, entry: './src/a.js', output: { path: __dirname + '/dist' },
        plugins: [{ apply: (compiler) => compiler.hooks.done.tap('break', (stats) => { stats.toJson = () => { throw new Error('broken'); }; }) }] });\n`
    };
    await withWebpack(
      files,
      async ({ heft, build, list, errors }) => {
        await build();
        expect(errors).toEqual([]);
        expect(heft.lines).toEqual(['Error: broken', `Did not write ${REPORT}: webpack-bundle-analyzer could not read the bundles`]);
        expect(list(FOLDER)).toEqual([]);
      },
      { production: true }
    );
  });

  it('writes a new report in watch mode only when the bundles change', async () => {
    await withWebpack(
      PROJECT,
      async ({ heft, watch, report, errors }) => {
        await watch();
        expect(heft.lines).toEqual([`Wrote ${REPORT}`]);
        expect(report(REPORT)).toEqual(BOTH);

        // saved without a change
        heft.write('src/a.js', SOURCES['src/a.js']);
        await watch();
        expect(heft.lines).toEqual([]);

        heft.write('src/a.js', 'console.log("alone");\n');
        await watch();
        expect(heft.lines).toEqual([`Wrote ${REPORT}`]);
        expect(report(REPORT)).toEqual({ ...BOTH, 'a.js': ['./src/a.js'] });

        // the report of the last good build stays while there is an error
        heft.write('src/a.js', 'import "./missing.js";\n');
        await watch();
        expect(errors.join()).toContain('missing.js');
        expect(heft.lines).toEqual([`Did not write ${REPORT}: webpack has errors`]);
        expect(report(REPORT)).toEqual({ ...BOTH, 'a.js': ['./src/a.js'] });
      },
      { options: { runIn: 'all' } }
    );
  });

  describe('never opens a browser or starts a server', () => {
    it('in a build', async () => {
      await withWebpack(
        PROJECT,
        async ({ build, list }) => {
          await build();
          expect(list(FOLDER)).toEqual(['report.html']);
        },
        { production: true }
      );
      expect(starts).toEqual({ servers: 0, programs: 0 });
    });

    it('in watch mode', async () => {
      await withWebpack(
        PROJECT,
        async ({ heft, watch, list }) => {
          await watch();
          heft.write('src/a.js', 'console.log("changed");\n');
          await watch();
          expect(heft.lines).toEqual([`Wrote ${REPORT}`]);
          expect(list(FOLDER)).toEqual(['report.html']);
        },
        { options: { runIn: 'all' } }
      );
      expect(starts).toEqual({ servers: 0, programs: 0 });
    });

    it.each([
      ['{ analyzerMode: "static" }', { servers: 0, programs: 1 }],
      ['', { servers: 1, programs: 0 }]
    ])('and these tests would notice: the analyzer with the options "%s" does', async (options, expected) => {
      const own = createRequire(import.meta.url).resolve('webpack-bundle-analyzer');
      const files = {
        ...SOURCES,
        'webpack.config.js': `const { BundleAnalyzerPlugin } = require(${JSON.stringify(own)});
          module.exports = ({ production }) => ({ ${COMMON}, entry: './src/a.js', output: { path: __dirname + '/dist' },
            infrastructureLogging: { level: 'none' }, plugins: [new BundleAnalyzerPlugin(${options})] });\n`
      };
      await withWebpack(files, ({ build }) => build());
      expect(starts).toEqual(expected);
    });
  });

  it('says once that there is no webpack task, and lets the build pass', async () => {
    await withFakeHeft(new BundleAnalyzerPlugin(), undefined, {}, async (heft) => {
      await heft.run();
      expect(heft.errors).toEqual([]);
      expect(heft.lines).toEqual([expect.stringContaining('no webpack task')]);
      await heft.run();
      expect(heft.lines).toEqual([]);
    });
  });
});
