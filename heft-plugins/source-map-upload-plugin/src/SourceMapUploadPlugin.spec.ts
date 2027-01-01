import { existsSync, globSync, mkdirSync, readFileSync, symlinkSync } from 'node:fs';
import { createRequire } from 'node:module';
import * as path from 'node:path';
import type { HeftConfiguration, IHeftTaskSession } from '@rushstack/heft';
import type { IWebpackPluginAccessor } from '@rushstack/heft-webpack5-plugin';
import {
  ACCOUNT,
  ANSWER,
  azAnswer,
  CONTAINER,
  METADATA,
  REQUEST_ID,
  TOKEN,
  withFakeAzure,
  type IFakeAnswer,
  type IFakeAzure,
  type IFakeAzureSetup,
  type IFakeRequest
} from './fakeAzure.spec.util.js';
import { withFakeHeft, type IFakeHeft } from './fakeHeft.spec.util.js';
import SourceMapUploadPlugin, { type ISourceMapUploadPluginOptions } from './SourceMapUploadPlugin.js';

const load = createRequire(import.meta.url);
const WEBPACK: string = '@rushstack/heft-webpack5-plugin/webpack5-plugin';
const OPTIONS: ISourceMapUploadPluginOptions = { accountUrl: ACCOUNT, container: CONTAINER, pathPrefix: 'my solution/1.2.0' };
const FOLDER: string = `${ACCOUNT}/${CONTAINER}/my%20solution/1.2.0/`;
const TENANT: string = '11111111-2222-4333-8444-555555555555';
// Goes straight to `az`, and does not look for a virtual machine first.
const CLI: Record<string, string> = { AZURE_TOKEN_CREDENTIALS: 'AzureCliCredential' };

interface IWebpackTask {
  accessor: IWebpackPluginAccessor;
  apply(session: IHeftTaskSession, configuration: HeftConfiguration, options?: object): void;
}

/** As SPFx with the source-maps plugin: two bundles, hidden maps, and copies of the bundles in release. */
const config = (devtool: string = "'hidden-source-map'", more: string = ''): Record<string, string> => ({
  'src/one.js': 'export function greet(name) {\n  return "hello " + name;\n}\nconsole.log(greet(window.userName));\n',
  'src/two.js': 'console.log("two", window.userName);\n',
  'webpack.config.js': `
    const copies = (test) => ({ apply: (compiler) => compiler.hooks.thisCompilation.tap('copies', (compilation) =>
      compilation.hooks.processAssets.tap({ name: 'copies', stage: 5001 }, () => {
        for (const { name, source } of compilation.getAssets()) {
          if (test.test(name)) compilation.emitAsset('../release/assets/' + name, source);
        }
      })) });
    const adds = (name, text) => ({ apply: (compiler) => compiler.hooks.thisCompilation.tap('adds', (compilation) =>
      compilation.hooks.processAssets.tap({ name: 'adds', stage: 5000 }, () =>
        compilation.emitAsset(name, new compiler.webpack.sources.RawSource(text)))) });
    module.exports = {
      mode: 'production',
      // It would drop the comment of a file that a test adds.
      optimization: { minimize: false },
      context: __dirname,
      entry: { one: './src/one.js', 'sub/two': './src/two.js' },
      devtool: ${devtool},
      output: { path: __dirname + '/dist', filename: '[name].js' },
      plugins: [${more || 'copies(/js$/)'}]
    };`
});
const MAPS: string[] = ['dist/one.js.map', 'dist/sub/two.js.map'];

interface IProject {
  heft: IFakeHeft;
  azure: IFakeAzure;
  /** Every .map file in the project. */
  maps(): string[];
  /** The real webpack task, and then this plugin's task. Returns everything that failed. */
  build(skipWebpack?: boolean): Promise<string>;
}

interface ISetup extends IFakeAzureSetup {
  options?: ISourceMapUploadPluginOptions | null;
  files?: Record<string, string>;
  production?: boolean;
  watch?: boolean;
  /** Without the webpack task in the phase. */
  noWebpack?: boolean;
}

/** What must never be in a message: the token, parts of it, and what Azure answered. */
const PRIVATE: RegExp = new RegExp(`fake-(header|payload|signature)|client-secret-value|${ANSWER}`);

async function withProject(
  { options = OPTIONS, files = config(), production = true, watch = false, noWebpack = false, ...azure }: ISetup,
  use: (project: IProject) => Promise<void>
): Promise<void> {
  const Webpack5Plugin = load('@rushstack/heft-webpack5-plugin/lib/Webpack5Plugin').default as new () => IWebpackTask;
  const task = new Webpack5Plugin();
  const errors: string[] = [];
  let webpack: (() => Promise<void>) | undefined;
  const quiet = (): void => {};
  const session = {
    parameters: { production, watch: false, getFlagParameter: () => ({ value: false }) },
    hooks: { run: { tapPromise: (_name: string, callback: () => Promise<void>) => (webpack = callback) }, runIncremental: { tapPromise: quiet } },
    logger: {
      emitError: (error: Error) => errors.push(error.message),
      emitWarning: quiet,
      terminal: { writeLine: quiet, writeVerboseLine: quiet, writeDebugLine: quiet }
    }
  } as unknown as IHeftTaskSession;
  const streams = [process.stdout, process.stderr];
  await withFakeAzure({ ...azure, env: { ...CLI, ...azure.env } }, (fake) =>
    withFakeHeft(
      new SourceMapUploadPlugin(),
      options ?? undefined,
      files,
      async (heft) => {
        const resolver = { resolvePackageAsync: async () => load.resolve('webpack') };
        task.apply(session, { buildFolderPath: heft.root, rigPackageResolver: resolver } as unknown as HeftConfiguration);
        await use({
          heft,
          azure: fake,
          maps: () => globSync('{dist,release}/**/*.map', { cwd: heft.root }).map((file) => file.replaceAll('\\', '/')).sort(),
          build: async (skipWebpack = false) => {
            if (!skipWebpack) await webpack!();
            expect(errors).toEqual([]);
            const printed: string[] = [];
            const writes = streams.map((stream) => stream.write);
            for (const stream of streams) stream.write = ((text: string) => printed.push(String(text)) > 0) as typeof stream.write;
            let thrown: unknown;
            try {
              await heft.run().catch((reason: unknown) => (thrown = reason));
            } finally {
              streams.forEach((stream, index) => (stream.write = writes[index]));
            }
            // With --debug, Heft prints the stack. Other tools print the cause.
            const { message = '', stack = '', cause } = (thrown ?? {}) as Error;
            expect(cause).toBeUndefined();
            expect([...printed, stack, ...heft.lines, ...heft.errors, ...heft.warnings].join('\n')).not.toMatch(PRIVATE);
            return [...(message ? [message] : []), ...heft.errors].join('\n');
          }
        });
      },
      { production, watch, accessors: noWebpack ? {} : { [WEBPACK]: task.accessor } }
    )
  );
}

/** A build that must fail, keep every map, and say why. */
async function fails(setup: ISetup, message: RegExp, check?: (project: IProject) => void): Promise<void> {
  await withProject(setup, async (project) => {
    const error = await project.build();
    expect(error).toMatch(message);
    for (const map of MAPS) expect(project.maps()).toContain(map);
    check?.(project);
  });
}

const refuse = (method: string, status: number, code: string = '', headers: Record<string, string> = {}): IFakeAzureSetup => ({
  answer: (request) => (request.method === method ? { status, headers: { 'x-ms-error-code': code, ...headers }, body: ANSWER } : undefined)
});

describe('a production build', () => {
  it('uploads every map, and then removes them', async () => {
    await withProject({}, async ({ build, maps, azure, heft }) => {
      const before: string[][] = [];
      azure.requests.push = (...items: IFakeRequest[]) => {
        before.push(maps());
        return Array.prototype.push.apply(azure.requests, items);
      };
      expect(await build()).toBe('');
      // All maps were there until the last request.
      expect(before).toEqual([MAPS, MAPS, MAPS]);
      expect(maps()).toEqual([]);
      expect(existsSync(path.join(heft.root, 'dist/one.js'))).toBe(true);
      expect(existsSync(path.join(heft.root, 'release/assets/one.js'))).toBe(true);
      expect([...azure.blobs.keys()].sort()).toEqual([`${FOLDER}one.js.map`, `${FOLDER}sub/two.js.map`]);
      expect(JSON.parse(azure.blobs.get(`${FOLDER}one.js.map`)!.toString()).sourcesContent[0]).toContain('function greet');
      expect(azure.requests.map(({ method }) => method)).toEqual(['HEAD', 'PUT', 'PUT']);
      expect(azure.requests[1].headers).toMatchObject({
        authorization: `Bearer ${TOKEN}`,
        'if-none-match': '*',
        'x-ms-blob-type': 'BlockBlob',
        'x-ms-version': '2021-12-02'
      });
      expect(azure.commands()).toEqual(['account get-access-token --output json --resource https://storage.azure.com']);
      expect(azure.refused).toEqual([]);
      expect(heft.lines).toEqual([
        `Uploaded to ${ACCOUNT}/${CONTAINER}/my solution/1.2.0/: one.js.map, sub/two.js.map`,
        'Removed source maps from the output: 2'
      ]);
    });
  });

  it('uses the top of the container without pathPrefix', async () => {
    await withProject({ options: { accountUrl: `${ACCOUNT}/`, container: CONTAINER } }, async ({ build, azure }) => {
      expect(await build()).toBe('');
      expect([...azure.blobs.keys()].sort()).toEqual([`${ACCOUNT}/${CONTAINER}/one.js.map`, `${ACCOUNT}/${CONTAINER}/sub/two.js.map`]);
    });
  });

  it('uploads a map that is also in release once, and removes both', async () => {
    await withProject({ files: config(undefined, 'copies(/one/)') }, async ({ build, maps, azure }) => {
      expect(await build()).toBe('');
      expect([...azure.blobs.keys()].sort()).toEqual([`${FOLDER}one.js.map`, `${FOLDER}sub/two.js.map`]);
      expect(maps()).toEqual([]);
    });
  });

  it('removes maps that are in the container already, such as after the same build', async () => {
    await withProject({}, async ({ build, maps, azure, heft }) => {
      expect(await build()).toBe('');
      const blobs = new Map(azure.blobs);
      await withProject({ blobs }, async (second) => {
        expect(await second.build()).toBe('');
        expect(second.maps()).toEqual([]);
        expect(second.heft.lines[0]).toBe(`Already in ${ACCOUNT}/${CONTAINER}/my solution/1.2.0/: one.js.map, sub/two.js.map`);
      });
      expect(maps()).toEqual([]);
      expect(heft.errors).toEqual([]);
    });
  });

  it('finds the sign-in of the Azure CLI without AZURE_TOKEN_CREDENTIALS', async () => {
    await withProject({ env: { AZURE_TOKEN_CREDENTIALS: '' } }, async ({ build, azure }) => {
      expect(await build()).toBe('');
      expect([...new Set(azure.refused)]).toEqual([METADATA]);
    });
  });

  for (const [account, host] of [
    [ACCOUNT, 'login.microsoftonline.com'],
    ['https://contoso.blob.core.usgovcloudapi.net', 'login.microsoftonline.us'],
    // Microsoft's library uses this name of login.chinacloudapi.cn.
    ['https://contoso.blob.core.chinacloudapi.cn', 'login.partner.microsoftonline.cn']
  ]) {
    it(`uploads to ${account}`, async () => {
      await withProject({ account, options: { ...OPTIONS, accountUrl: account } }, async ({ build, azure }) => {
        expect(await build()).toBe('');
        expect(azure.blobs.size).toBe(2);
        expect(azure.commands()).toEqual(['account get-access-token --output json --resource https://storage.azure.com']);
      });
    });

    it(`sends the AZURE_ variables to ${host} only`, async () => {
      const env = {
        AZURE_TOKEN_CREDENTIALS: 'EnvironmentCredential',
        AZURE_TENANT_ID: TENANT,
        AZURE_CLIENT_ID: REQUEST_ID,
        AZURE_CLIENT_SECRET: 'client-secret-value',
        // The cloud of the account decides.
        AZURE_AUTHORITY_HOST: 'https://login.example.com'
      };
      await fails({ account, env, options: { ...OPTIONS, accountUrl: account } }, /^Could not sign in to Azure\./, ({ azure }) => {
        expect([...new Set(azure.refused)]).toEqual([host]);
        expect(azure.requests).toEqual([]);
      });
    }, 90_000);
  }
});

describe('an upload that fails', () => {
  it('keeps every map when a later one is refused, and works after that', async () => {
    let isOpen = false;
    const answer = ({ url, method }: IFakeRequest): IFakeAnswer | undefined =>
      !isOpen && method === 'PUT' && url.includes('two') ? { status: 403, headers: { 'x-ms-error-code': 'AuthorizationPermissionMismatch' }, body: ANSWER } : undefined;
    await withProject({ answer }, async ({ build, maps, azure, heft }) => {
      expect(await build()).toMatch(
        new RegExp(`^Could not upload sub/two\\.js\\.map to ${ACCOUNT}/${CONTAINER} \\(HTTP 403, request ${REQUEST_ID}\\)\\. .*Storage Blob Data Contributor`)
      );
      expect(maps()).toEqual(MAPS);
      expect(azure.blobs.size).toBe(1);
      isOpen = true;
      expect(await build(true)).toBe('');
      expect(maps()).toEqual([]);
      expect(azure.blobs.size).toBe(2);
      expect(heft.lines[1]).toMatch(/^Already in .*: one\.js\.map$/);
    });
  });

  for (const [name, setup, message] of [
    ['the firewall', refuse('HEAD', 403, 'AuthorizationFailure'), /network settings of the storage account/],
    ['no right to see the container', refuse('HEAD', 403, 'AuthorizationPermissionMismatch'), /Could not check who can read https.*Storage Blob Data Contributor/],
    ['no container', refuse('HEAD', 404, 'ContainerNotFound'), /There is no such container/],
    ['a redirect', refuse('PUT', 307, '', { location: 'https://example.com/' }), /HTTP 307/],
    ['a checksum that is wrong', refuse('PUT', 400, 'Md5Mismatch'), /HTTP 400/],
    ['an answer that is not from Azure', refuse('PUT', 200), /did not confirm the upload of one\.js\.map \(HTTP 200/],
    ['an upload that something else answered', refuse('PUT', 201), /did not confirm the upload of one\.js\.map \(HTTP 201/],
    ['a page in place of the container', refuse('HEAD', 200, '', { 'content-type': 'text/html' }), /^Could not find out who can read the container https.*Nothing was uploaded/],
    ['another 2xx status for the container', refuse('HEAD', 204, '', { 'x-ms-version': '2021-12-02' }), /^Could not find out who can read the container .*HTTP 204/],
    ['another tenant', refuse('HEAD', 401, 'InvalidAuthenticationInfo', { 'www-authenticate': `Bearer authorization_uri=https://login.microsoftonline.com/${TENANT}/oauth2/authorize resource_id=https://storage.azure.com` }), new RegExp(`az login --tenant ${TENANT}`)],
    ['a tenant that is not an id', refuse('HEAD', 401, '', { 'www-authenticate': `Bearer authorization_uri=https://login.microsoftonline.com/${ANSWER}/` }), /to the tenant of the storage account/],
    ['a connection that closes', { answer: ({ method }: IFakeRequest) => (method === 'PUT' ? { hangUp: true } : undefined) }, /The connection to .* failed/]
  ] as [string, IFakeAzureSetup, RegExp][]) {
    it(`keeps every map after ${name}`, () => fails(setup, message));
  }

  it('waits for a busy account, and gives up after three more tries', async () => {
    await fails(refuse('PUT', 503, 'ServerBusy', { 'retry-after': '7' }), /HTTP 503/, ({ azure, heft }) => {
      expect(azure.waits).toEqual([7, 7, 7]);
      expect(heft.lines[0]).toMatch(/is busy \(HTTP 503, .*Trying again in 7 seconds/);
    });
  });

  it('tries again after a dropped connection, and accepts a map that had arrived', async () => {
    const blobs = new Map<string, Buffer>();
    let isFirst = true;
    const answer = ({ method, url, body }: IFakeRequest): IFakeAnswer | undefined => {
      if (method !== 'PUT' || !isFirst) return undefined;
      isFirst = false;
      blobs.set(url, body);
      return { hangUp: true };
    };
    await withProject({ blobs, answer }, async ({ build, maps, azure, heft }) => {
      expect(await build()).toBe('');
      expect(azure.waits).toEqual([5]);
      expect(heft.lines[0]).toMatch(/dropped the connection \(\w+\)\. Trying again in 5 seconds$/);
      expect(maps()).toEqual([]);
    });
  });

  it('accepts a map that arrived although the answer was an error', async () => {
    const blobs = new Map<string, Buffer>();
    let isFirst = true;
    const answer = ({ method, url, body }: IFakeRequest): IFakeAnswer | undefined => {
      if (method !== 'PUT' || !isFirst) return undefined;
      isFirst = false;
      blobs.set(url, body);
      return { status: 500 };
    };
    await withProject({ blobs, answer }, async ({ build, maps }) => {
      expect(await build()).toBe('');
      expect(maps()).toEqual([]);
    });
  });

  it('never replaces another map', async () => {
    const blobs = new Map([[`${FOLDER}one.js.map`, Buffer.from('{"version":3}')]]);
    await fails({ blobs }, /one\.js\.map is there already, with another source map\. It was not replaced/, ({ azure }) => {
      expect(azure.blobs.get(`${FOLDER}one.js.map`)!.toString()).toBe('{"version":3}');
    });
  });

  for (const access of ['blob', 'container'] as const) {
    it(`uploads nothing to a container with the access level "${access}"`, async () => {
      await fails({ access }, /^Everyone on the internet may read the container/, ({ azure }) => expect(azure.blobs.size).toBe(0));
    });
  }

  it('says that nobody is signed in', async () => {
    await fails({ az: 'echo "Please run az login" >&2; exit 1' }, /^Not signed in to Azure\./, ({ azure }) => expect(azure.requests).toEqual([]));
  });

  it('does not show what the sign-in printed', async () => {
    await fails({ az: `echo 'Bearer ${TOKEN}'` }, /^(Not signed in|Could not sign in) to Azure/);
    await fails({ az: azAnswer(`${TOKEN} x`) }, /is not a token/);
  });
});

describe('the output', () => {
  /** Fails before anybody has to sign in. */
  const early = (setup: ISetup, message: RegExp): Promise<void> => fails(setup, message, ({ azure }) => expect(azure.commands()).toEqual([]));

  it('refuses bundles that point to the maps next to them', () =>
    early({ files: config("'source-map'") }, /^These files point to a source map next to them.*: dist\/one\.js, dist\/sub\/two\.js\. Nothing was uploaded/));

  it('refuses a map of another build', () => early({ files: { ...config(), 'release/assets/old.js.map': '{}' } }, /did not write in this build: release\/assets\/old\.js\.map/));

  it('refuses different maps with one name', () =>
    early({ files: config(undefined, "adds('../release/assets/one.js.map', '{}')") }, /are different source maps with one name/));

  it('warns when the bundles have the address of the storage', async () => {
    const files = config(undefined, `adds('a.js', 'x()\\n//# sourceMappingURL=${FOLDER}a.js.map')`);
    await withProject({ files }, async ({ build, heft, maps }) => {
      expect(await build()).toBe('');
      expect(heft.lines[0]).toBe(
        `The bundles have the address of your storage, and everyone who loads them can read it: ${FOLDER}. Browsers cannot open a private map ` +
          'there. To leave it out, remove "sourceMappingUrl" from @andrewconnell/heft-source-maps-plugin.'
      );
      expect(maps()).toEqual([]);
    });
  });

  it('warns when the bundles point to another server', async () => {
    const files = config(undefined, "adds('a.css', 'a{}\\n/*# sourceMappingURL=https://maps.example.com/one/a.css.map*/')");
    await withProject({ files }, async ({ build, heft }) => {
      expect(await build()).toBe('');
      expect(heft.lines[0]).toBe('The bundles point to https://maps.example.com/one/ for their source maps. This plugin does not put them there.');
    });
  });

  it('fails without maps, and names the plugin that creates them', async () => {
    await withProject({ files: config('false') }, async ({ build, azure }) => {
      expect(await build()).toMatch(/^There are no source maps to upload\..*heft-source-maps-plugin/);
      expect(azure.commands()).toEqual([]);
    });
  });

  it('fails when the package would have the maps', () => {
    const task = { taskPlugin: { pluginPackage: '@andrewconnell/heft-source-maps-plugin', options: { includeInPackage: true } } };
    const heftJson = JSON.stringify({ phasesByName: { build: {}, 'package-solution': { tasksByName: { maps: task } } } });
    return early({ files: { ...config(), 'config/heft.json': heftJson } }, /"includeInPackage" on, which publishes the source maps/);
  });

  describe('when the package would have the maps, also in a file that config/heft.json extends', () => {
    const task = { taskPlugin: { pluginPackage: '@andrewconnell/heft-source-maps-plugin', options: { includeInPackage: true } } };
    const base = JSON.stringify({ phasesByName: { 'package-solution': { tasksByName: { maps: task } } } });
    const child = (from: string, more: object = {}): string =>
      JSON.stringify({ extends: from, phasesByName: { build: {}, 'package-solution': { tasksByName: { other: {} } }, ...more } });
    const rig = { 'node_modules/my-rig/package.json': '{ "name": "my-rig", "version": "1.0.0" }', 'node_modules/my-rig/profiles/default/config/heft.json': base };
    const rigJson = JSON.stringify({ rigPackageName: 'my-rig' });

    for (const [name, files] of [
      ['a file next to it', { 'config/heft-base.json': base, 'config/heft.json': child('./heft-base.json') }],
      ['two files up', { 'config/heft-base.json': base, 'config/heft-more.json': child('./heft-base.json'), 'config/heft.json': child('./heft-more.json') }],
      ['a package', { ...rig, 'config/heft.json': child('my-rig/profiles/default/config/heft.json') }],
      ['a rig, without config/heft.json', { ...rig, 'config/rig.json': rigJson }]
    ] as [string, Record<string, string>][]) {
      it(`fails with ${name}`, () => early({ files: { ...config(), ...files } }, /"includeInPackage" on/));
    }

    it('passes when config/heft.json turns the option off again', async () => {
      const off = { 'package-solution': { tasksByName: { maps: { taskPlugin: { options: { includeInPackage: false } } } } } };
      await withProject({ files: { ...config(), 'config/heft-base.json': base, 'config/heft.json': child('./heft-base.json', off) } }, async ({ build }) =>
        expect(await build()).toBe('')
      );
    });
  });

  it('finds the maps when dist is a link to another folder', async () => {
    await withProject({}, async ({ build, heft, maps, azure }) => {
      mkdirSync(path.join(heft.root, 'temp/output'), { recursive: true });
      symlinkSync(path.join(heft.root, 'temp/output'), path.join(heft.root, 'dist'), 'junction');
      expect(await build()).toBe('');
      expect(maps()).toEqual([]);
      expect(globSync('temp/output/**/*.map', { cwd: heft.root })).toEqual([]);
      expect(existsSync(path.join(heft.root, 'temp/output/one.js'))).toBe(true);
      expect(azure.blobs.size).toBe(2);
    });
  });

  it('refuses CSS that points to a map next to it on the line of the code', () => {
    const plugins = "adds('a.css', 'a{color:red}/*# sourceMappingURL=a.css.map */'), adds('a.css.map', '{}')";
    return early({ files: config(undefined, plugins) }, /^These files point to a source map next to them.*: dist\/a\.css\./);
  });

  it('fails when it does not wait for webpack', async () => {
    await withProject({}, async ({ build }) => {
      expect(await build(true)).toMatch(/"taskDependencies": \["webpack"\]/);
    });
  });

  it('fails in a phase without webpack', async () => {
    await withProject({ noWebpack: true }, async ({ build, maps }) => {
      expect(await build()).toMatch(/move this task to the "build" phase/);
      expect(maps()).toEqual(MAPS);
    });
  });
});

describe('a map inside a script', () => {
  const MAP = JSON.stringify({ version: 3, sources: ['secret.ts'], sourcesContent: ['x'.repeat(30_000)], names: [], mappings: 'AAAA' });
  const BASE64 = `data:application/json;charset=utf-8;base64,${Buffer.from(MAP).toString('base64')}`;
  const IS_IN = /^These files contain their source map, which everyone who can load them could read: /;
  const early = (files: Record<string, string>, message: RegExp): Promise<void> => fails({ files }, message, ({ azure }) => expect(azure.commands()).toEqual([]));
  /** Changes the text of a bundle, after webpack wrote its map. */
  const changes = (name: string, text: string): string =>
    `{ apply: (compiler) => compiler.hooks.thisCompilation.tap('changes', (compilation) => compilation.hooks.processAssets.tap({ name: 'changes', stage: 4000 }, () =>
      compilation.updateAsset(${JSON.stringify(name)}, (source) => new compiler.webpack.sources.RawSource(${text})))) }`;
  const add = (file: string, text: string): string => `adds(${JSON.stringify(file)}, ${JSON.stringify(text)})`;

  it('fails for one bundle, with a map of its own for the other', () => {
    const maps = `new (require(${JSON.stringify(load.resolve('webpack'))}).SourceMapDevToolPlugin)`;
    return early(config('false', `${maps}({ include: /one/ }), ${maps}({ include: /two/, filename: '[file].map', append: false }), ${add('one.js.map', '{}')}`), new RegExp(`${IS_IN.source}dist/one\\.js\\. Nothing was uploaded`));
  });

  it('fails when every map is in a bundle', async () => {
    await withProject({ files: config("'inline-source-map'") }, async ({ build }) => expect(await build()).toMatch(IS_IN));
  });

  it('fails for maps in eval, where each module has one', async () => {
    await withProject({ files: config("'eval-source-map'") }, async ({ build }) => expect(await build()).toMatch(IS_IN));
  });

  for (const [name, comment] of [
    ['over 10 kB', `//# sourceMappingURL=${BASE64}`],
    ['above other code', `//# sourceMappingURL=${BASE64}\n/* license */\n${'y();'.repeat(5_000)}`],
    ['with quotes in its type', `//# ${`sourceMappingURL=${BASE64}`.replace('utf-8', '"utf-8"')}`],
    ['that is not base64', `//# sourceMappingURL=data:application/json,${encodeURIComponent(MAP)}`],
    ['that is plain JSON', `//# sourceMappingURL=data:application/json,${MAP}`]
  ]) {
    it(`fails for a map ${name}`, () => early(config(undefined, changes('one.js', `source.source() + ${JSON.stringify(`\n${comment}`)}`)), /dist\/one\.js\. Nothing was uploaded/));
  }

  for (const [name, text] of [
    ['code that makes a map', `f("//# sourceMappingURL=data:application/json;base64," + btoa(m));\ng("\\n//# sourceMappingURL=data:application/json," + encodeURIComponent(m));`],
    ['a template that makes a map', 'f(`\n//# sourceMappingURL=data:application/json;base64,${btoa(m)}`);'],
    ['a text that is no map', '//# sourceMappingURL=data:application/json;base64,bm90IGEgbWFwIGF0IGFsbCwganVzdCB0ZXh0\nx();']
  ]) {
    it(`passes without a word for ${name}`, async () => {
      await withProject({ files: config(undefined, changes('one.js', `source.source() + ${JSON.stringify(`\n${text}`)}`)) }, async ({ build, heft }) => {
        expect(await build()).toBe('');
        expect(heft.lines).toHaveLength(2);
      });
    });
  }

  for (const [name, plugin, file] of [
    ['a script that the project copies', add('lib/vendor.js', `v()\n//# sourceMappingURL=${BASE64}`), 'dist/lib/vendor.js'],
    ['a style sheet that the project copies', add('vendor.css', `a{}/*# sourceMappingURL=${BASE64} */`), 'dist/vendor.css'],
    ['a library that has a style sheet in a string', changes('one.js', `source.source() + ${JSON.stringify(`\nstyle("a{}/*# sourceMappingURL=${BASE64} */");`)}`), 'dist/one.js']
  ]) {
    it(`passes and warns for ${name}`, async () => {
      await withProject({ files: config(undefined, plugin) }, async ({ build, heft, maps }) => {
        expect(await build()).toBe('');
        expect(heft.lines[0]).toContain(`source map of a library, or one that this plugin cannot place: ${file}.`);
        expect(maps()).toEqual([]);
      });
    });
  }

  it('warns for a file that an earlier build left', async () => {
    await withProject({ files: { ...config(), 'release/assets/old.js': `v()\n//# sourceMappingURL=${BASE64}` } }, async ({ build, heft }) => {
      expect(await build()).toBe('');
      expect(heft.lines[0]).toContain('cannot place: release/assets/old.js.');
    });
  });
});

describe('a map that css-loader writes as an object', () => {
  const css = JSON.stringify({ loader: load.resolve('css-loader') });
  const sass = JSON.stringify({ loader: load.resolve('sass-loader'), options: { implementation: load.resolve('sass') } });
  const IS_IN = /^These files contain the source map of a module in their code, .*: dist\/one\.js\. Nothing was uploaded\. .*"sourceMap": false.* load it at run time instead\./;
  const OWN = '/* only-in-the-map */\n.own { color: red; }\n';
  const project = (one: string, files: Record<string, string>, use: string[] = [css], more: string = '', minimize: boolean = true): Record<string, string> => ({
    ...config(),
    'webpack.config.js': config()['webpack.config.js']
      .replace('minimize: false', `minimize: ${minimize}`)
      .replace('entry:', `module: { rules: [{ test: /\\.s?css$/, use: [${use.join()}] }] }, ${more} entry:`),
    'src/one.js': one,
    ...files
  });
  const fixed = (files: Record<string, string>, line?: RegExp): Promise<void> =>
    withProject({ files }, async ({ build, heft, maps }) => {
      expect(await build()).toBe('');
      expect(heft.lines).toHaveLength(line ? 3 : 2);
      if (line) expect(heft.lines[0]).toMatch(line);
      expect(maps()).toEqual([]);
    });
  const LIBRARY = /source map of a library, or one that this plugin cannot place: dist\/one\.js\./;
  const show = (from: string): string => `import * as all from '${from}';\nconsole.log(all);\n`;

  for (const minimize of [true, false]) {
    const kind = minimize ? 'minified' : 'not minified';
    it(`fails for the project's own style sheet, ${kind}`, () =>
      fails({ files: project(show('./own.css'), { 'src/own.css': OWN }, [css], '', minimize) }, IS_IN, ({ azure, heft }) => {
        expect(readFileSync(path.join(heft.root, 'dist/one.js'), 'utf8')).toContain('only-in-the-map');
        expect(azure.commands()).toEqual([]);
      }));

    it(`fails behind Sass, ${kind}`, () =>
      fails({ files: project(show('./own.scss'), { 'src/own.scss': '$c: red;\n// only-in-the-map\n.own { .in { color: $c; } }\n' }, [css, sass], '', minimize) }, IS_IN));

    it(`passes and warns for the style sheet of a library, ${kind}`, () =>
      fixed(project(show('lib/own.css'), { 'node_modules/lib/own.css': OWN }, [css], '', minimize), LIBRARY));

    it(`passes without a word for libraries that handle maps, ${kind}`, () =>
      fixed(
        project(
          ['source-map', 'css-loader/dist/runtime/api', 'css-loader/dist/runtime/sourceMaps'].map((name, index) => `import * as m${index} from ${JSON.stringify(load.resolve(name))};\nconsole.log(m${index});`).join('\n'),
          {},
          [css],
          "resolve: { fallback: { fs: false, path: false, url: false } },",
          minimize
        )
      ));
  }

  it('fails when a library and the project each have one', () =>
    fails({ files: project(`${show('./own.css')}import * as b from 'lib/own.css'; console.log(b);`, { 'src/own.css': OWN, 'node_modules/lib/own.css': OWN }) }, IS_IN));

  it('passes and warns for a library that was built with such a map', () => {
    const map = JSON.stringify({ version: 3, sources: ['webpack://./src/own.css'], names: [], mappings: 'AAAA', sourcesContent: [OWN], sourceRoot: '' });
    return fixed(project(show('lib'), { 'node_modules/lib/index.js': `export const list = ["a", ${map}];` }), LIBRARY);
  });

  it('passes with "sourceMap": false', () =>
    fixed(project(show('./own.css'), { 'src/own.css': OWN }, [JSON.stringify({ loader: load.resolve('css-loader'), options: { sourceMap: false } })])));
});

describe('builds that upload nothing', () => {
  for (const [name, setup, line] of [
    ['no options', { options: null }, 'Nothing to upload. Set the "accountUrl" and "container" options in config/heft.json.'],
    ['a development build', { production: false }, 'Uploaded nothing: only production builds upload source maps.'],
    ['watch mode', { watch: true }, 'Uploaded nothing: watch mode keeps the source maps. Run "heft build --production" to upload them.']
  ] as [string, ISetup, string][]) {
    it(`keeps the maps with ${name}, and says so once`, async () => {
      await withProject(setup, async ({ build, maps, azure, heft }) => {
        expect(await build()).toBe('');
        expect(heft.lines).toEqual([line]);
        expect(await build(true)).toBe('');
        expect(heft.lines).toEqual([]);
        expect(maps()).toEqual(MAPS);
        expect(azure.commands()).toEqual([]);
        expect(azure.requests).toEqual([]);
      });
    });
  }
});

describe('options', () => {
  const SECRET = 'c2VjcmV0';
  for (const accountUrl of [
    'contoso',
    '',
    'http://contoso.blob.core.windows.net',
    'https://contoso.blob.core.windows.net:8443',
    'https://contoso.blob.core.windows.net/source-maps',
    `https://contoso.blob.core.windows.net/?sv=2024&sig=${SECRET}`,
    `https://contoso.blob.core.windows.net/#${SECRET}`,
    `https://user:${SECRET}@contoso.blob.core.windows.net`,
    `DefaultEndpointsProtocol=https;AccountName=contoso;AccountKey=${SECRET}==;EndpointSuffix=core.windows.net`,
    'https://contoso.blob.core.windows.net.example.com',
    'https://blob.core.windows.net',
    'https://a.b.blob.core.windows.net',
    'https://contoso.z1.blob.storage.azure.net',
    'https://contoso.web.core.windows.net',
    'https://contoso.blob.core.windows.net.',
    'https://maps.example.com',
    'http://127.0.0.1:10000/devstoreaccount1'
  ]) {
    it(`refuses the address ${accountUrl}`, async () => {
      // A wrong option fails a development build too.
      for (const production of [true, false]) {
        await fails({ production, options: { ...OPTIONS, accountUrl } }, /^The "accountUrl" option is not the address/, ({ azure, heft }) => {
          expect(azure.commands()).toEqual([]);
          expect([...heft.lines, ...heft.errors].join()).not.toContain(SECRET);
        });
      }
    });
  }

  for (const container of ['', 'ab', '$web', '$root', 'Source-Maps', 'a--b', '-maps', 'maps/one', `maps?sig=${SECRET}`, 'a'.repeat(64)]) {
    it(`refuses the container "${container}"`, () => fails({ options: { ...OPTIONS, container } }, /^The "container" option is not the name(?!.*c2VjcmV0)/));
  }

  for (const pathPrefix of ['/', '/one', 'one//two', '../other', 'one/../two', './one', 'one.', 'one\\two', `one?sig=${SECRET}`, 'one#two', 'one%2e', 'https://x', `key=${SECRET}`, 'a\nb']) {
    it(`refuses the prefix ${JSON.stringify(pathPrefix)}`, () =>
      fails({ options: { ...OPTIONS, pathPrefix } }, /^The "pathPrefix" option is not a folder(?!.*c2VjcmV0)/));
  }

  for (const [options, message] of [
    [{ container: CONTAINER }, /^The "accountUrl" option is not set/],
    [{ pathPrefix: 'one' }, /^The "accountUrl" option is not set/],
    [{ accountUrl: ACCOUNT }, /^The "container" option is not set/]
  ] as [ISourceMapUploadPluginOptions, RegExp][]) {
    it(`needs more than ${Object.keys(options).join()}`, () => fails({ options }, message));
  }
});

it('has the options in the JSON schema', () => {
  const schema = JSON.parse(readFileSync(path.resolve('src/schemas/heft-source-map-upload-plugin.schema.json'), 'utf8')) as { properties: object };
  expect(Object.keys(schema.properties)).toEqual(['accountUrl', 'container', 'pathPrefix']);
});
