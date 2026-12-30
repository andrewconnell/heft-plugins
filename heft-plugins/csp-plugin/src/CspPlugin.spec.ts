import CspPlugin from './CspPlugin.js';
import { withFakeHeft } from './fakeHeft.spec.util.js';
import { withWebpack } from './webpackTask.spec.util.js';

const HEAD = (count: string): string => `Found ${count} in the bundles. Addresses that are put together at run time, or passed through a function, an object or a package's own loader, can be missing.`;
const MANUAL = '    Add it to "Trusted script sources" in the SharePoint admin center:';
const AUTOMATIC = '    SharePoint adds it when the solution is installed:';

const CONFIG = (more: string = ''): string => `module.exports = ({ production }) => ({
  mode: production ? 'production' : 'development', context: __dirname,
  entry: './lib/index.js', output: { path: __dirname + '/dist' }, ${more} });\n`;
const loads = (host: string): string => `SPComponentLoader.loadScript('https://${host}/lib/api');\n`;
const PROJECT = {
  'webpack.config.js': CONFIG(),
  'lib/index.js': `import './used.js';\nexport const link = 'https://docs.example.com/scripts';\n`,
  'lib/used.js': loads('cdn.example.com'),
  'src/used.ts': ''
};

/** A webpack plugin that writes a manifest, as SPFx does. */
const MANIFEST = (resources: object): string => `plugins: [{ apply(compiler) {
  compiler.hooks.thisCompilation.tap('test', (compilation) => compilation.hooks.processAssets.tap({ name: 'test', stage: 5000 }, () => {
    const { RawSource } = compiler.webpack.sources;
    compilation.emitAsset('1.manifest.json', new RawSource(${JSON.stringify(JSON.stringify({ loaderConfig: { scriptResources: resources } }))}));
    compilation.emitAsset('2.manifest.json', new RawSource('not JSON'));
  }));
} }]`;

describe('CspPlugin', () => {
  for (const production of [false, true]) {
    it(`lists what a person must add, in a ${production ? 'production' : 'development'} build`, async () => {
      await withWebpack(
        PROJECT,
        async ({ heft, build, errors }) => {
          await build();
          expect(errors).toEqual([]);
          expect(heft.lines).toEqual([HEAD('1 script origin'), '  https://cdn.example.com', `${MANUAL} src/used.ts`]);
        },
        { production }
      );
    });
  }

  it('says so when there are none', async () => {
    await withWebpack({ ...PROJECT, 'lib/used.js': '' }, async ({ heft, build, errors }) => {
      await build();
      expect(errors).toEqual([]);
      expect(heft.lines).toEqual([HEAD('no script origins')]);
    });
  });

  it('finds externals in the manifests, and knows that SharePoint adds them', async () => {
    const resources = {
      jquery: { type: 'path', path: 'https://code.example.com/jquery.js' },
      strings: { type: 'localizedPath', defaultPath: 'https://i18n.example.com/en.js', paths: { 'nl-nl': { path: 'https://nl.example.com/nl.js', integrity: 'x' } } },
      own: { type: 'path', path: 'own_1234.js' },
      react: { type: 'component', id: '1', version: '18.0.0' }
    };
    await withWebpack({ ...PROJECT, 'webpack.config.js': CONFIG(MANIFEST(resources)) }, async ({ heft, build, errors }) => {
      await build();
      expect(errors).toEqual([]);
      expect(heft.lines).toEqual([
        HEAD('4 script origins'),
        '  https://cdn.example.com',
        `${MANUAL} src/used.ts`,
        '  https://code.example.com',
        `${AUTOMATIC} "jquery" in "externals" in config/config.json`,
        '  https://i18n.example.com',
        `${AUTOMATIC} "strings" in "externals" in config/config.json`,
        '  https://nl.example.com',
        `${AUTOMATIC} "strings" in "externals" in config/config.json`
      ]);
    });
  });

  it('gives both reasons for an origin that a setting and the code use', async () => {
    const resources = { lib: { type: 'path', path: 'https://cdn.example.com/lib.js' } };
    await withWebpack({ ...PROJECT, 'webpack.config.js': CONFIG(MANIFEST(resources)) }, async ({ heft, build }) => {
      await build();
      expect(heft.lines.slice(1)).toEqual([
        '  https://cdn.example.com',
        `${AUTOMATIC} "lib" in "externals" in config/config.json`,
        `${MANUAL} src/used.ts`
      ]);
    });
  });

  describe('with cdnBasePath', () => {
    const none = { ...PROJECT, 'lib/used.js': '' };
    const cdn = (cdnBasePath: string): string => `{\n  // the "CDN" /* of the team */\n  "cdnBasePath": "${cdnBasePath}",\n}`;
    const NOT_INCLUDED = '{ "solution": { "includeClientSideAssets": false } }';

    it('lists it when the package does not have the bundles', async () => {
      const files = { ...none, 'config/write-manifests.json': cdn('https://cdn.example.com/a/'), 'config/package-solution.json': NOT_INCLUDED };
      await withWebpack(files, async ({ heft, build }) => {
        await build();
        expect(heft.lines).toEqual([HEAD('1 script origin'), '  https://cdn.example.com', `${AUTOMATIC} "cdnBasePath" in config/write-manifests.json`]);
      });
    });

    it('says that a slash is missing', async () => {
      const files = { ...none, 'config/write-manifests.json': cdn('https://cdn.example.com/a'), 'config/package-solution.json': NOT_INCLUDED };
      await withWebpack(files, async ({ heft, build }) => {
        await build();
        expect(heft.lines).toContainEqual(expect.stringMatching(/^Add a slash to the end of "cdnBasePath"/));
      });
    });

    it.each([
      ['the package has the bundles', 'https://cdn.example.com/a', '{ "solution": { "includeClientSideAssets": true, }, }'],
      ['it is still the text of a new project', '<!-- PATH TO CDN -->', NOT_INCLUDED]
    ])('leaves it out when %s', async (_, address, solution) => {
      const files = { ...none, 'config/write-manifests.json': cdn(address), 'config/package-solution.json': solution };
      await withWebpack(files, async ({ heft, build, errors }) => {
        await build();
        expect(errors).toEqual([]);
        expect(heft.lines).toEqual([HEAD('no script origins')]);
      });
    });

    it('fails the webpack task, and names the file, when it cannot be read', async () => {
      await withWebpack({ ...none, 'config/package-solution.json': '{ "solution": ' }, async ({ build }) => {
        await expect(build()).rejects.toThrow(/^Could not read config\/package-solution\.json/);
      });
    });
  });

  it('says when Microsoft allows an origin already', async () => {
    await withWebpack({ ...PROJECT, 'lib/used.js': loads('js.monitor.azure.com') + loads('res-1.cdn.office.net') }, async ({ heft, build }) => {
      await build();
      expect(heft.lines).toHaveLength(5);
      expect(heft.lines[2]).toMatch(/^ {4}SharePoint Online allows it by default, according to Microsoft\. Check that/);
      expect(heft.lines[4]).toBe(heft.lines[2]);
    });
  });

  it('says that an http address must become https, and not that SharePoint must trust it', async () => {
    await withWebpack({ ...PROJECT, 'lib/used.js': loads('cdn.example.com').replace('https:', 'http:') }, async ({ heft, build }) => {
      await build();
      expect(heft.lines.slice(1)).toEqual([
        '  http://cdn.example.com',
        "    Change the address to https. Browsers block http scripts on SharePoint's https pages: src/used.ts"
      ]);
    });
  });

  it('leaves out code that is not in the bundles of a production build', async () => {
    const files = {
      ...PROJECT,
      'lib/index.js': `import { used } from './used.js';\nused();\n`,
      'lib/used.js': `export function used() { ${loads('cdn.example.com')} }\nexport function other() { ${loads('other.example.com')} }\n`
    };
    await withWebpack(
      files,
      async ({ heft, build }) => {
        await build();
        expect(heft.lines).toEqual([HEAD('1 script origin'), '  https://cdn.example.com', expect.anything()]);
      },
      { production: true }
    );
  });

  it('finds code in lazy chunks, and names a package and not its files', async () => {
    const files = {
      ...PROJECT,
      'lib/index.js': `import('@scope/a');\nimport('b');\n`,
      'node_modules/@scope/a/index.js': loads('cdn.example.com') + 'import "./deep/a.js";',
      'node_modules/@scope/a/deep/a.js': loads('cdn.example.com'),
      'node_modules/b/index.js': loads('cdn.example.com')
    };
    await withWebpack(files, async ({ heft, build, errors }) => {
      await build();
      expect(errors).toEqual([]);
      expect(heft.lines[2]).toBe(`${MANUAL} the package @scope/a, the package b`);
    });
  });

  it('never shows more of an address than its origin', async () => {
    const files = { ...PROJECT, 'lib/used.js': `loadScript('https://me:s3cret@maps.example.com/js?key=s3cret');\n` };
    await withWebpack(
      files,
      async ({ heft, build, errors }) => {
        await build();
        expect(heft.lines[1]).toBe('  https://maps.example.com');
        expect(errors).toHaveLength(1);
        expect([...heft.lines, ...errors].join()).not.toContain('s3cret');
      },
      { options: { declared: [] } }
    );
  });

  describe('with declared', () => {
    it('passes when every origin is in it', async () => {
      await withWebpack(
        { ...PROJECT, 'lib/used.js': loads('cdn.example.com') + loads('a.example.net') },
        async ({ heft, build, errors }) => {
          await build();
          expect(errors).toEqual([]);
          expect(heft.lines).toHaveLength(5);
        },
        { options: { declared: ['https://cdn.example.com/', '*.example.net'] } }
      );
    });

    it('fails for an origin that is not in it, and says where it is and what to do', async () => {
      await withWebpack(
        { ...PROJECT, 'lib/used.js': loads('cdn.example.com') + loads('other.example.com') },
        async ({ build, errors }) => {
          await build();
          expect(errors).toEqual([
            expect.stringMatching(/^The bundles load scripts from https:\/\/other\.example\.com, which is not in the "declared" option: src\/used\.ts\. .*config\/heft\.json/)
          ]);
        },
        { options: { declared: ['cdn.example.com'] } }
      );
    });

    it('allows none when it is empty', async () => {
      await withWebpack(
        PROJECT,
        async ({ build, errors }) => {
          await build();
          expect(errors).toHaveLength(1);
        },
        { options: { declared: [] } }
      );
    });

    it('names an entry that nothing uses, and passes', async () => {
      await withWebpack(
        PROJECT,
        async ({ heft, build, errors }) => {
          await build();
          expect(errors).toEqual([]);
          expect(heft.lines.at(-1)).toMatch(/^In the "declared" option, and not found in the bundles: unused\.example\.com\. /);
        },
        { options: { declared: ['cdn.example.com', 'unused.example.com'] } }
      );
    });

    it('fails for an entry that is wrong, with or without webpack', async () => {
      const options = { declared: ['cdn.example.com', 'https://cdn.example.com/npm/'] };
      await withWebpack(
        PROJECT,
        async ({ heft, build }) => {
          await build();
          expect(heft.lines).toEqual([]);
          await expect(heft.run()).rejects.toThrow('The "declared" option has "https://cdn.example.com/npm/"');
        },
        { options }
      );
      await withFakeHeft(new CspPlugin(), options, {}, async (heft) => {
        await expect(heft.run()).rejects.toThrow('The "declared" option');
      });
    });
  });

  it('works with a list of configs, and knows an unused entry only when all are done', async () => {
    const files = {
      'lib/a.js': loads('a.example.com'),
      'lib/b.js': loads('b.example.com'),
      'webpack.config.js': `const plugins = [];
        module.exports = ['a', 'b'].map((name) => ({ name, plugins, mode: 'development', context: __dirname, entry: './lib/' + name + '.js', output: { path: __dirname + '/dist/' + name } }));\n`
    };
    await withWebpack(
      files,
      async ({ heft, build, errors }) => {
        await build();
        expect(errors).toEqual([]);
        expect(heft.lines.filter((line) => line.startsWith('Found 1 '))).toHaveLength(2);
        expect(heft.lines.filter((line) => line.includes('not found in the bundles'))).toEqual([expect.stringContaining(': c.example.com.')]);
      },
      { options: { declared: ['a.example.com', 'b.example.com', 'c.example.com'] } }
    );
  });

  it('only says that it did not look when webpack has errors', async () => {
    await withWebpack(
      { ...PROJECT, 'lib/index.js': `import './missing.js';\nimport './used.js';\n` },
      async ({ heft, build, errors }) => {
        await build();
        expect(errors).toEqual([expect.stringContaining('missing.js')]);
        expect(heft.lines).toEqual(['Did not look for script origins: webpack has errors']);
      },
      { options: { declared: [] } }
    );
  });

  for (const emitOnErrors of [true, false]) {
    it(`says the same when webpack ${emitOnErrors ? 'writes the bundles anyway' : 'writes nothing'}, and recovers`, async () => {
      const files = { ...PROJECT, 'webpack.config.js': CONFIG(`optimization: { emitOnErrors: ${emitOnErrors} }`), 'lib/used.js': `import './missing.js';` };
      await withWebpack(files, async ({ heft, watch, errors }) => {
        await watch();
        expect(errors).toHaveLength(1);
        expect(heft.lines).toEqual(['Did not look for script origins: webpack has errors']);
        heft.write('lib/used.js', loads('cdn.example.com'));
        await watch();
        expect(errors).toEqual([]);
        expect(heft.lines).toHaveLength(3);
        heft.write('lib/used.js', `import './missing.js';`);
        await watch();
        expect(heft.lines).toEqual(['Did not look for script origins: webpack has errors']);
      });
    }, 20_000);
  }

  it('sees an error that only a child compilation has', async () => {
    const child = `plugins: [{ apply: (compiler) => compiler.hooks.make.tapAsync('child', (compilation, done) => {
      const child = compilation.createChildCompiler('child', {}, [new compiler.webpack.EntryPlugin(__dirname, './lib/missing.js', 'child')]);
      child.runAsChild((error) => {
        // some plugins keep the errors of their child to themselves
        compilation.errors.length = 0;
        done(error);
      });
    }) }]`;
    await withWebpack({ ...PROJECT, 'webpack.config.js': CONFIG(child) }, async ({ heft, build }) => {
      await build();
      expect(heft.lines).toEqual(['Did not look for script origins: webpack has errors']);
    });
  });

  it('does its work when webpack finds the bundles too large, after it wrote them', async () => {
    const files = { ...PROJECT, 'webpack.config.js': CONFIG(`performance: { hints: 'error', maxAssetSize: 1, maxEntrypointSize: 1 }`) };
    await withWebpack(
      files,
      async ({ heft, build, errors }) => {
        await build();
        expect(errors.join()).toContain('size limit');
        expect(errors.at(-1)).toContain('https://cdn.example.com');
        expect(heft.lines[0]).toBe(HEAD('1 script origin'));
      },
      { options: { declared: [] } }
    );
  });

  it('still does its work when another plugin has added an error before it', async () => {
    const other = `plugins: [{ apply: (compiler) => compiler.hooks.done.tap({ name: 'other', stage: -1000 }, (stats) => {
      stats.compilation.errors.push(new Error('from another plugin'));
    }) }]`;
    await withWebpack(
      { ...PROJECT, 'webpack.config.js': CONFIG(other) },
      async ({ heft, build, errors }) => {
        await build();
        expect(heft.lines[0]).toBe(HEAD('1 script origin'));
        expect(errors).toEqual([expect.stringContaining('from another plugin'), expect.stringContaining('https://cdn.example.com')]);
      },
      { options: { declared: [] } }
    );
  });

  it('in watch mode, reports what is new, and fails until it is fixed', async () => {
    await withWebpack(
      PROJECT,
      async ({ heft, watch, errors }) => {
        await watch();
        expect(errors).toEqual([]);
        expect(heft.lines).toHaveLength(3);

        heft.write('lib/used.js', loads('cdn.example.com') + loads('other.example.com'));
        await watch();
        expect(errors).toEqual([expect.stringContaining('https://other.example.com')]);
        expect(heft.lines).toHaveLength(5);

        // the same text again: nothing to say, and it still fails
        heft.write('lib/used.js', loads('cdn.example.com') + loads('other.example.com'));
        await watch();
        expect(errors).toEqual([expect.stringContaining('https://other.example.com')]);
        expect(heft.lines).toEqual([]);

        heft.write('lib/used.js', 'broken(');
        await watch();
        expect(errors).toHaveLength(1);
        expect(heft.lines).toEqual(['Did not look for script origins: webpack has errors']);

        heft.write('lib/used.js', loads('cdn.example.com'));
        await watch();
        expect(errors).toEqual([]);
        expect(heft.lines).toHaveLength(3);

        // another change that does not matter
        heft.write('lib/used.js', `${loads('cdn.example.com')}console.log(1);\n`);
        await watch();
        expect(errors).toEqual([]);
        expect(heft.lines).toEqual([]);
      },
      { options: { declared: ['cdn.example.com'] } }
    );
  }, 30_000);

  it('says once that there is no webpack task, and lets the build pass', async () => {
    await withFakeHeft(new CspPlugin(), undefined, {}, async (heft) => {
      await heft.run();
      expect(heft.errors).toEqual([]);
      expect(heft.lines).toEqual([expect.stringContaining('no webpack task')]);
      // watch mode runs it again
      await heft.run();
      expect(heft.lines).toEqual([]);
    });
  });
});
