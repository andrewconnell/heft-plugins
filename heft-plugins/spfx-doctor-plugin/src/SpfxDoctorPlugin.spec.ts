import type { Compiler } from 'webpack';
import { FINDING_IDS } from './findings.js';
import { withFakeHeft } from './fakeHeft.spec.util.js';
import SpfxDoctorPlugin, { type ISpfxDoctorPluginOptions } from './SpfxDoctorPlugin.js';
import { withWebpack, type IProject } from './webpackTask.spec.util.js';

const RIG = 'node_modules/@microsoft/spfx-web-build-rig';

/** A project whose Sass has this version. */
const withSass = (version: string): Record<string, string> => ({
  'package.json': '{}',
  [`${RIG}/package.json`]: '{ "version": "1.24.2" }',
  [`${RIG}/node_modules/@rushstack/heft-sass-plugin/package.json`]: '{ "version": "1.0.0" }',
  'node_modules/sass-embedded/package.json': JSON.stringify({ version })
});

const MISMATCH = {
  'package.json': JSON.stringify({ dependencies: { '@microsoft/sp-http': '1.24.2', '@microsoft/sp-loader': '1.24.2' } }),
  'node_modules/@microsoft/sp-http/package.json': '{ "version": "1.24.2", "license": "https://aka.ms/spfx/license" }',
  'node_modules/@microsoft/sp-loader/package.json': '{ "version": "1.23.0", "license": "https://aka.ms/spfx/license" }'
};

const NO_BUNDLE = expect.stringContaining('The bundle is not checked: this phase has no webpack task');

describe('the packages and Sass files', () => {
  it('reports @import when the installed Sass deprecates it', async () => {
    const files = { ...withSass('1.85.1'), 'src/a.scss': `\n@import 'b';`, 'src/_b.scss': '.b { top: 0; }' };
    await withFakeHeft(new SpfxDoctorPlugin(), undefined, files, async (heft) => {
      await heft.run();
      expect(heft.errors).toEqual([]);
      expect(heft.lines).toEqual([
        'Checked the packages and 2 Sass files: 1 finding',
        expect.stringMatching(/^sass-import: .*: src\/a\.scss:2\. Fix: Load the files with @use/),
        NO_BUNDLE
      ]);
    });
  });

  it('does not report @import for the Sass of SPFx 1.22, which has no other way for some files', async () => {
    await withFakeHeft(new SpfxDoctorPlugin(), {}, { ...withSass('1.77.8'), 'src/a.scss': `@import 'b';` }, async (heft) => {
      await heft.run();
      expect(heft.lines[0]).toBe('Checked the packages and 1 Sass file: no findings');
    });
  });

  it('fails the build when "strict" is on', async () => {
    await withFakeHeft(new SpfxDoctorPlugin(), { strict: true }, MISMATCH, async (heft) => {
      await heft.run();
      expect(heft.errors).toEqual([expect.stringMatching(/"strict" option: spfx-version-mismatch: .* Fix: /)]);
    });
  });

  it('leaves out what is in "ignore", and says so', async () => {
    const options: ISpfxDoctorPluginOptions = { strict: true, ignore: ['spfx-version-mismatch'] };
    await withFakeHeft(new SpfxDoctorPlugin(), options, MISMATCH, async (heft) => {
      await heft.run();
      expect(heft.errors).toEqual([]);
      expect(heft.lines[0]).toBe('Checked the packages and 0 Sass files: no findings, and 1 ignored');
    });
  });

  it('refuses an unknown ID in "ignore", and lists the IDs', async () => {
    const start = withFakeHeft(new SpfxDoctorPlugin(), { ignore: ['whole-lodash', 'lodsh'] }, {}, async () => {});
    await expect(start).rejects.toThrow(/"ignore" option has an unknown ID: "lodsh"\..*spfx-version-mismatch.*whole-lodash/);
    await withFakeHeft(new SpfxDoctorPlugin(), { ignore: [...FINDING_IDS] }, {}, async () => {});
  });

  it('finds @import in many files, and lists them in order', async () => {
    const names = Array.from({ length: 120 }, (_, index) => `src/${String(index).padStart(3, '0')}.scss`);
    const files = { ...withSass('1.85.1'), ...Object.fromEntries(names.map((name) => [name, `@import 'b';`])) };
    await withFakeHeft(new SpfxDoctorPlugin(), {}, files, async (heft) => {
      await heft.run();
      expect(heft.lines[1]).toContain('src/000.scss:1, src/001.scss:1, ');
      expect(heft.lines[1]).toContain('src/009.scss:1 and 110 more');
    });
  });

  it('in watch mode, checks again only when a file changed, and keeps failing until then', async () => {
    const files = { ...withSass('1.85.1'), 'src/a.scss': `@import 'b';` };
    await withFakeHeft(new SpfxDoctorPlugin(), { strict: true }, files, async (heft) => {
      await heft.runIncremental();
      expect(heft.errors).toHaveLength(1);
      expect(heft.lines).toHaveLength(2);
      await heft.runIncremental();
      expect(heft.errors).toHaveLength(1);
      expect(heft.lines).toEqual([]);
      heft.write('src/a.scss', `@use 'b';`);
      await heft.runIncremental();
      expect(heft.errors).toEqual([]);
      heft.write('package.json', MISMATCH['package.json']);
      heft.write('node_modules/@microsoft/sp-http/package.json', MISMATCH['node_modules/@microsoft/sp-http/package.json']);
      heft.write('node_modules/@microsoft/sp-loader/package.json', MISMATCH['node_modules/@microsoft/sp-loader/package.json']);
      await heft.runIncremental();
      expect(heft.errors).toEqual([expect.stringContaining('spfx-version-mismatch')]);
    });
  });

  it('in watch mode, says when it cannot check, and recovers', async () => {
    const files = { ...withSass('1.85.1'), 'src/a.scss': '' };
    for (const strict of [false, true]) {
      await withFakeHeft(new SpfxDoctorPlugin(), { strict }, files, async (heft) => {
        heft.write('package.json', '{');
        await heft.runIncremental();
        // Without "strict", nothing that the plugin does fails the build.
        const message = expect.stringContaining('Could not check the packages and 1 Sass file: ');
        expect(heft.errors).toEqual(strict ? [message] : []);
        expect(heft.lines).toEqual(strict ? [NO_BUNDLE] : [message, NO_BUNDLE]);
        heft.write('package.json', '{}');
        await heft.runIncremental();
        expect(heft.errors).toEqual([]);
        expect(heft.lines[0]).toContain('no findings');
      });
    }
  });
});

// Compiled stylesheets, as SPFx's loader turns them into modules: class
// names only for .module.scss, and what the file itself exports.
const LOADER = `module.exports = function (css) {
  const names = /\\.module\\./.test(this.resourcePath) || css.includes(':export');
  return 'globalThis.css = 1;' + (names ? 'export default { box: "box_1" };' : 'import "./empty.js";');
};`;

const config = (more: string = ''): string => `module.exports = {
  mode: 'development', devtool: false, context: __dirname,
  // The events of the file system can take seconds on a busy computer.
  watchOptions: { poll: 100, aggregateTimeout: 20 },
  entry: { main: './lib/main.js' },
  output: { path: __dirname + '/dist', libraryTarget: 'amd' },
  externals: ['react', 'react-dom', '@microsoft/sp-http', 'Strings'],
  resolve: { extensions: ['.js', '.css'] },
  module: { rules: [{ test: /\\.css$/, use: __dirname + '/loader.js' }] },
  ...{ ${more} }
};`;

const project = (main: string, files: Record<string, string> = {}, more?: string): Record<string, string> => ({
  'package.json': '{}',
  'webpack.config.js': config(more),
  'loader.js': LOADER,
  'lib/empty.js': '',
  'lib/main.js': main,
  ...files
});

const library = (folder: string, version: string, code: string = 'module.exports = 1;'): Record<string, string> => ({
  [`${folder}/package.json`]: JSON.stringify({ version, main: './index.js' }),
  [`${folder}/index.js`]: code
});

async function findings(files: Record<string, string>, options?: ISpfxDoctorPluginOptions): Promise<string[]> {
  let lines: string[] = [];
  for (const production of [false, true]) {
    await withWebpack(
      files,
      async ({ heft, build, errors }) => {
        await build();
        expect(errors).toEqual([]);
        expect(heft.lines[0]).toMatch(/^Checked \d bundles?: /);
        const found = heft.lines.slice(1);
        // Both kinds of build must find the same.
        if (production) expect(found.map((line) => line.replace(/\d+ kB/g, ''))).toEqual(lines.map((line) => line.replace(/\d+ kB/g, '')));
        lines = found;
      },
      { options, production }
    );
  }
  return lines;
}

describe('the bundle', () => {
  it('has no findings for normal imports', async () => {
    const main = `
      import React from 'react';
      import { http } from '@microsoft/sp-http';
      import debounce from 'lodash/debounce';
      import tiny from 'tiny';
      import { renderToString } from 'react-dom/server';
      import styles from './a.module.scss';
      import theme from './theme.scss';
      import './global.scss';
      console.log(React, http, debounce, tiny, renderToString, styles.box, theme.box);`;
    const found = await findings(
      project(main, {
        'lib/a.module.scss.css': '',
        'lib/theme.scss.css': ':export { box: 1 }',
        'lib/global.scss.css': '',
        'node_modules/lodash/package.json': '{ "version": "4.0.0", "main": "lodash.js" }',
        'node_modules/lodash/debounce.js': 'module.exports = 1;',
        'node_modules/react-dom/package.json': '{ "version": "17.0.1" }',
        'node_modules/react-dom/server.js': 'exports.renderToString = 1;',
        ...library('node_modules/tiny', '1.0.0', `module.exports = require('tslib');`),
        ...library('node_modules/tiny/node_modules/tslib', '2.9.1'),
        ...library('node_modules/tslib', '2.3.1')
      })
    );
    expect(found).toEqual([]);
  });

  it('reports a second copy of a package, with its versions and who imports it', async () => {
    const found = await findings(
      project(`import a from 'a'; import dates from 'dates'; console.log(a, dates);`, {
        ...library('node_modules/a', '1.0.0', `module.exports = require('dates');`),
        ...library('node_modules/a/node_modules/dates', '1.5.0'),
        ...library('node_modules/dates', '2.0.0'),
        'src/main.tsx': ''
      })
    );
    expect(found).toHaveLength(1);
    expect(found[0]).toMatch(/^duplicate-package: There are 2 copies of dates in main: /);
    expect(found[0]).toContain('node_modules/a/node_modules/dates (1.5.0, 1 kB), imported by a');
    expect(found[0]).toContain('node_modules/dates (2.0.0, 1 kB), imported by src/main.tsx');
  });

  const TWO_DATES = {
    ...library('node_modules/a', '1.0.0', `module.exports = require('dates');`),
    ...library('node_modules/a/node_modules/dates', '1.5.0'),
    ...library('node_modules/dates', '2.0.0')
  };
  const USES_DATES = `import a from 'a'; import dates from 'dates'; console.log(a, dates);`;

  it('gives the form of "overrides" that npm accepts', async () => {
    const [other] = await findings(project(USES_DATES, TWO_DATES));
    expect(other).toContain('add "dates": "<version>" to "overrides" in package.json');
    for (const field of ['dependencies', 'devDependencies']) {
      const [direct] = await findings(project(USES_DATES, { ...TWO_DATES, 'package.json': JSON.stringify({ [field]: { dates: '2.0.0' } }) }));
      expect(direct).toContain('add "dates": "$dates" to "overrides" in package.json');
      expect(direct).toContain('npm update dates');
    }
  });

  it('suggests npm dedupe for two copies of one version', async () => {
    const [found] = await findings(project(USES_DATES, { ...TWO_DATES, ...library('node_modules/a/node_modules/dates', '2.0.0') }));
    expect(found).toContain('npm dedupe');
    expect(found).not.toContain('older version');
  });

  it.each([
    ['no package.json', undefined],
    ['a package.json without a version', '{ "type": "module", "sideEffects": false }']
  ])('does not call files that a library ships inside itself a copy: %s', async (_name, nested) => {
    const inside = 'node_modules/teams/dist/node_modules/.pnpm/dates@1.5.0/node_modules/dates';
    const files = {
      ...library('node_modules/teams', '1.0.0', `module.exports = require('./dist/node_modules/.pnpm/dates@1.5.0/node_modules/dates/index.js');`),
      [`${inside}/index.js`]: '',
      ...(nested && { [`${inside}/package.json`]: nested }),
      ...library('node_modules/dates', '2.0.0')
    };
    expect(await findings(project(`import teams from 'teams'; import dates from 'dates'; console.log(teams, dates);`, files))).toEqual([]);
  });

  it('counts the files that a library ships inside itself as part of the library', async () => {
    const inside = 'dist/node_modules/dates/index.js';
    const files = {
      ...library('node_modules/a', '1.0.0', `module.exports = [require('teams')];`),
      ...library('node_modules/a/node_modules/teams', '1.0.0', `module.exports = require('./${inside}');`),
      [`node_modules/a/node_modules/teams/${inside}`]: '1;'.repeat(2500),
      ...library('node_modules/teams', '2.0.0')
    };
    const [found] = await findings(project(`import a from 'a'; import teams from 'teams'; console.log(a, teams);`, files));
    expect(found).toContain('node_modules/a/node_modules/teams (1.0.0, 5 kB), imported by a;');
  });

  it('never writes "undefined" for a package without a version', async () => {
    const files = { 'node_modules/react/index.js': 'module.exports = 1;' };
    await withWebpack(project(`import React from './../node_modules/react/index.js'; console.log(React);`, files), async ({ heft, build }) => {
      await build();
      expect(heft.lines[1]).toContain('node_modules/react (no version, ');
    });
  });

  it('looks in the parts of a bundle that load later', async () => {
    const found = await findings(
      project(`import dates from 'dates'; import('a').then(console.log, dates);`, {
        ...library('node_modules/a', '1.0.0', `module.exports = require('dates');`),
        ...library('node_modules/a/node_modules/dates', '1.5.0'),
        ...library('node_modules/dates', '2.0.0')
      })
    );
    expect(found).toEqual([expect.stringMatching(/^duplicate-package/)]);
  });

  it('accepts two versions in two bundles', async () => {
    const files = project(
      `import a from 'a'; console.log(a);`,
      {
        'lib/other.js': `import dates from 'dates'; console.log(dates);`,
        ...library('node_modules/a', '1.0.0', `module.exports = require('dates');`),
        ...library('node_modules/a/node_modules/dates', '1.5.0'),
        ...library('node_modules/dates', '2.0.0')
      },
      `entry: { main: './lib/main.js', other: './lib/other.js' }`
    );
    expect(await findings(files)).toEqual([]);
  });

  it('reports a file of an SPFx package in the bundle', async () => {
    const found = await findings(
      project(`import { x } from '@microsoft/sp-http/lib/x'; console.log(x);`, {
        ...library('node_modules/@microsoft/sp-http', '1.24.2'),
        'node_modules/@microsoft/sp-http/lib/x.js': 'export const x = 1;'
      })
    );
    expect(found).toEqual([
      expect.stringMatching(/^bundled-external: .* own copy of @microsoft\/sp-http.* imported by lib\/main\.js\. Fix: Import from "@microsoft\/sp-http"/)
    ]);
  });

  it('reports React when the project takes it out of the externals', async () => {
    const files = project(`import React from 'react'; console.log(React);`, {
      ...library('node_modules/react', '18.3.1', `module.exports = require('./cjs/react.js');`),
      'node_modules/react/cjs/react.js': 'module.exports = 1;'
    });
    await withWebpack(files, async ({ heft, accessor, build }) => {
      // What config/spfx-customize-webpack.js does.
      accessor.hooks.onConfigure.tap({ name: 'project', stage: Number.MAX_SAFE_INTEGER }, (item) => {
        [item].flat()[0]!.externals = [];
      });
      await build();
      expect(heft.lines[1]).toMatch(/^bundled-external: .* own copy of react, .*node_modules\/react \(18\.3\.1, .*Check that config\/spfx-customize-webpack\.js/);
    });
  });

  it('reports all of lodash when the project imports it, and not when a library does', async () => {
    const lodash = { 'node_modules/lodash/package.json': '{ "version": "4.0.0" }', 'node_modules/lodash/lodash.js': 'exports.pick = 1;' };
    const resolve = `resolve: { alias: { lodash$: __dirname + '/node_modules/lodash/lodash.js' } }`;
    const own = await findings(project(`import { pick } from 'lodash'; console.log(pick);`, lodash, resolve));
    expect(own).toEqual([expect.stringMatching(/^whole-lodash: .* imported by lib\/main\.js.* if it has the function/)]);
    const other = { ...lodash, ...library('node_modules/a', '1.0.0', `module.exports = require('lodash');`) };
    expect(await findings(project(`import a from 'a'; console.log(a);`, other, resolve))).toEqual([]);
  });

  it('reports class names from a stylesheet that is not a module', async () => {
    const found = await findings(
      project(`import styles from './Box.scss.css'; export const box = () => styles.box;`, {
        'lib/Box.scss.css': '',
        'src/Box.scss': '',
        'src/main.ts': ''
      })
    );
    expect(found).toEqual([
      expect.stringMatching(/^sass-not-module: src\/Box\.scss has no class names .*\(src\/main\.ts\).*Rename it to Box\.module\.scss/)
    ]);
  });
});

describe('the bundle and other parts of the build', () => {
  // Each round starts webpack or waits for it.
  const SLOW = 30_000;
  const LODASH = {
    'node_modules/lodash/package.json': '{ "version": "4.0.0", "main": "lodash.js" }',
    'node_modules/lodash/lodash.js': 'exports.pick = 1;'
  };
  const USES_LODASH = `import { pick } from 'lodash'; console.log(pick);`;

  /** Adds an error when webpack is done, before this plugin's own check. */
  function failFirst({ accessor }: IProject): void {
    accessor.hooks.onConfigure.tap({ name: 'other', stage: -1 }, (item) => {
      const config = [item].flat()[0]!;
      config.plugins = [
        {
          apply: (compiler) =>
            compiler.hooks.done.tap({ name: 'other', stage: -1 }, ({ compilation }) => {
              compilation.errors.push(new Error('from another plugin') as (typeof compilation.errors)[number]);
            })
        }
      ];
    });
  }

  it('fails the build when "strict" is on, and names the option', async () => {
    await withWebpack(
      project(USES_LODASH, LODASH),
      async ({ build, errors }) => {
        await build();
        expect(errors).toEqual([expect.stringMatching(/SPFx doctor, with the "strict" option: whole-lodash: /)]);
      },
      { options: { strict: true } }
    );
  });

  it('leaves the errors of webpack to webpack', async () => {
    await withWebpack(
      project(`${USES_LODASH} import './missing';`, LODASH),
      async ({ heft, build, errors }) => {
        await build();
        expect(errors).toEqual([expect.stringContaining('missing')]);
        expect(heft.lines).toEqual(['The bundles are not checked: webpack has errors']);
      },
      { options: { strict: true } }
    );
  });

  it('still checks when another plugin reported an error first', async () => {
    await withWebpack(
      project(USES_LODASH, LODASH),
      async (current) => {
        failFirst(current);
        await current.build();
        expect(current.errors).toEqual([expect.stringContaining('from another plugin'), expect.stringContaining('whole-lodash')]);
      },
      { options: { strict: true } }
    );
  });

  it.each(['build', 'watch'] as const)("still checks when webpack's own size limit fails the build (%s)", async (mode) => {
    const limit = `performance: { hints: 'error', maxAssetSize: 1, maxEntrypointSize: 1 }`;
    await withWebpack(
      project(USES_LODASH, LODASH, limit),
      async (current) => {
        await current[mode]();
        expect(current.errors.join()).toContain('size limit');
        expect(current.errors.join()).toContain('whole-lodash');
        expect(current.heft.lines).toEqual(['Checked 1 bundle: 1 finding']);
      },
      { options: { strict: true } }
    );
  });

  it('says when it cannot check the bundle, and fails the build only when "strict" is on', async () => {
    const files = {
      ...library('node_modules/a', '1.0.0', `module.exports = require('dates');`),
      ...library('node_modules/a/node_modules/dates', '1.5.0'),
      ...library('node_modules/dates', '2.0.0')
    };
    for (const strict of [false, true]) {
      await withWebpack(
        project(`import a from 'a'; import dates from 'dates'; console.log(a, dates);`, files),
        async ({ heft, accessor, build, errors }) => {
          accessor.hooks.onConfigure.tap('other', (item) => {
            const breaks = { apply: (compiler: Compiler) => compiler.hooks.emit.tap('other', () => heft.write('node_modules/dates/package.json', '{')) };
            [item].flat()[0]!.plugins!.push(breaks);
          });
          await build();
          const message = expect.stringContaining('Could not check the bundle: ');
          expect(errors).toEqual(strict ? [message] : []);
          expect(heft.lines).toEqual(strict ? [] : [message]);
        },
        { options: { strict } }
      );
    }
  });

  it('in watch mode, follows each change, and goes on after errors', async () => {
    await withWebpack(
      project(USES_LODASH, LODASH),
      async (current) => {
        const { heft, watch, errors } = current;
        failFirst(current);
        await watch();
        expect(errors).toEqual([expect.stringContaining('from another plugin'), expect.stringContaining('whole-lodash')]);
        // An error of webpack itself, and then none: the flag must not stay.
        heft.write('lib/main.js', `${USES_LODASH} import './missing';`);
        await watch();
        expect(errors.join()).toContain('missing');
        expect(errors.join()).not.toContain('whole-lodash');
        expect(heft.lines).toEqual(['The bundles are not checked: webpack has errors']);
        heft.write('lib/main.js', `${USES_LODASH} console.log(2);`);
        await watch();
        expect(errors.join()).toContain('whole-lodash');
        heft.write('lib/main.js', 'console.log(3);');
        await watch();
        expect(errors.join()).not.toContain('whole-lodash');
        expect(heft.lines).toEqual(['Checked 1 bundle: no findings']);
      },
      { options: { strict: true } }
    );
  }, SLOW);

  it('in watch mode, a file that was saved without a change keeps the errors, and is not checked again', async () => {
    await withWebpack(
      project(USES_LODASH, LODASH),
      async ({ heft, watch, errors }) => {
        await watch();
        heft.write('lib/main.js', USES_LODASH);
        await watch();
        expect(errors).toEqual([expect.stringContaining('whole-lodash')]);
        expect(heft.lines).toEqual([]);
      },
      { options: { strict: true } }
    );
  }, SLOW);
});
