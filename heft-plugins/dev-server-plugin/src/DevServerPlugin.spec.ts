import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { createServer, type AddressInfo } from 'node:net';
import type { IWebpackPluginAccessor } from '@rushstack/heft-webpack5-plugin';
import type { Configuration } from 'webpack';
import DevServerPlugin, { type IDevServerPluginOptions } from './DevServerPlugin.js';
import { withFakeHeft, type IFakeHeft } from './fakeHeft.spec.util.js';
import { spfxConfig } from './spfxConfig.spec.util.js';

const load = createRequire(import.meta.url);

interface IStart {
  heft: IFakeHeft;
  /** Runs the hooks as Microsoft's webpack task does. Returns the exit code when the plugin ends Heft. */
  configure(config: Configuration | Configuration[]): Promise<number | undefined>;
  hooks: IWebpackPluginAccessor['hooks'];
}

class Exit extends Error {
  public constructor(public readonly code: number) {
    super(`exit ${code}`);
  }
}

async function start(options: IDevServerPluginOptions | undefined, use: (started: IStart) => Promise<void>, isServeMode: boolean = true): Promise<void> {
  // The hooks of Microsoft's own webpack task.
  const Webpack5Plugin = load('@rushstack/heft-webpack5-plugin/lib/Webpack5Plugin').default as new () => { accessor: IWebpackPluginAccessor };
  const { hooks } = new Webpack5Plugin().accessor;
  const exit = process.exit;
  process.exit = ((code: number) => {
    throw new Exit(code);
  }) as typeof process.exit;
  try {
    await withFakeHeft(
      new DevServerPlugin(),
      options,
      {},
      (heft) =>
        use({
          heft,
          hooks,
          configure: async (config) => {
            try {
              await hooks.onConfigure.promise(config);
              await hooks.onAfterConfigure.promise(config);
            } catch (error) {
              if (error instanceof Exit) return error.code;
              throw error;
            }
            return undefined;
          }
        }),
      { accessors: { '@rushstack/heft-webpack5-plugin/webpack5-plugin': { hooks, parameters: { isServeMode } } } }
    );
  } finally {
    process.exit = exit;
  }
}

/** A port that was free a moment ago. */
async function freePort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  await new Promise((resolve) => server.close(resolve));
  return port;
}

describe('DevServerPlugin', () => {
  it('changes the port in every place that SPFx puts it', async () => {
    const port = await freePort();
    await start({ port }, async ({ heft, configure }) => {
      const { config, manifests, query } = spfxConfig();
      expect(await configure(config)).toBeUndefined();
      const page = `https://example.com/_layouts/workbench.aspx?debugManifestsFile=https%3A%2F%2Flocalhost%3A${port}%2Ftemp%2Fbuild%2Fmanifests.js&debug=true&noredir=true`;
      expect(config.devServer).toEqual({
        host: 'localhost',
        port,
        hot: true,
        open: page,
        client: { overlay: false, webSocketURL: { hostname: 'localhost', port, protocol: 'wss' } }
      });
      expect(manifests.debugInternalModuleBaseUrls).toEqual([`https://localhost:${port}/dist/`]);
      expect(manifests.cumulativeManifestProcessor._options.baseUrl).toBe(`https://localhost:${port}`);
      expect(query.get('debugManifestsFile')).toBe(`https://localhost:${port}/temp/build/manifests.js`);
      expect(heft.lines).toEqual([`The dev server uses port ${port} in place of 4321. The page that opens is ${page}`]);
    });
  });

  it('wins over another port and host in config/serve.json', async () => {
    const port = await freePort();
    await start({ port }, async ({ configure }) => {
      const { config, manifests, query } = spfxConfig({ port: 5000, hostname: '127.0.0.1', page: 'https://127.0.0.1:5000/page.html' });
      expect(await configure(config)).toBeUndefined();
      expect(config.devServer?.open).toMatch(`https://127.0.0.1:${port}/page.html?debugManifestsFile=https%3A%2F%2F127.0.0.1%3A${port}%2F`);
      expect(manifests.debugInternalModuleBaseUrls).toEqual([`https://127.0.0.1:${port}/dist/`]);
      expect(manifests.cumulativeManifestProcessor._options.baseUrl).toBe(`https://127.0.0.1:${port}`);
      expect(query.get('debugManifestsFile')).toMatch(`https://127.0.0.1:${port}/`);
    });
  });

  it('works for a container, where SPFx uses two hosts', async () => {
    const port = await freePort();
    await start({ port }, async ({ configure }) => {
      const { config, manifests, query } = spfxConfig({ ipAddress: '0.0.0.0' });
      expect(await configure(config)).toBeUndefined();
      expect(manifests.debugInternalModuleBaseUrls).toEqual([`https://localhost:${port}/dist/`]);
      expect(query.get('debugManifestsFile')).toBe(`https://0.0.0.0:${port}/temp/build/manifests.js`);
    });
  });

  it('corrects the address of libraries when config/serve.json has the same port', async () => {
    const port = await freePort();
    await start({ port }, async ({ heft, configure }) => {
      const { config, manifests } = spfxConfig({ port });
      delete config.devServer!.open; // --nobrowser
      expect(await configure(config)).toBeUndefined();
      expect(manifests.cumulativeManifestProcessor._options.baseUrl).toBe(`https://localhost:${port}`);
      expect(heft.lines).toEqual([`The dev server uses port ${port}.`]);
    });
  });

  it.each([4400, 80, 443])('gives libraries an https address when config/serve.json has no "https", from port %s', async (from) => {
    const port = await freePort();
    await start({ port }, async ({ configure }) => {
      const { config, manifests, query } = spfxConfig({ port: from, https: false });
      expect(await configure(config)).toBeUndefined();
      // The dev server always uses https.
      expect(manifests.cumulativeManifestProcessor._options.baseUrl).toBe(`https://localhost:${port}`);
      expect(query.get('debugManifestsFile')).toBe(`http://localhost:${port}/temp/build/manifests.js`);
    });
  });

  it('leaves the same port of another host alone', async () => {
    const port = await freePort();
    await start({ port }, async ({ configure }) => {
      const { config } = spfxConfig({ page: 'https://example.com:4321/page' });
      expect(await configure(config)).toBeUndefined();
      expect(config.devServer?.open).toMatch('https://example.com:4321/page?');
    });
  });

  it('changes the config with the dev server when there is a list', async () => {
    const port = await freePort();
    await start({ port }, async ({ configure }) => {
      const { config } = spfxConfig();
      const other = { mode: 'none' as const };
      expect(await configure([other, config])).toBeUndefined();
      expect(config.devServer?.port).toBe(port);
      expect(other).toEqual({ mode: 'none' });
    });
  });

  it('runs after SPFx, and before the files of the project', async () => {
    const port = await freePort();
    await start({ port }, async ({ hooks, configure }) => {
      const config: Configuration = {};
      const seen: unknown[] = [];
      hooks.onConfigure.tap('spfx', () => void Object.assign(config, spfxConfig().config));
      hooks.onConfigure.tap({ name: 'project', stage: Number.MAX_SAFE_INTEGER }, () => void seen.push((config as { devServer?: { port: number } }).devServer?.port));
      expect(await configure(config)).toBeUndefined();
      expect(seen).toEqual([port]);
    });
  });

  it('adds client settings to those of SPFx, and keeps the address', async () => {
    const serve = { port: await freePort() };
    await start({ client: { logging: 'none', overlay: { warnings: false } } }, async ({ heft, configure }) => {
      const { config, manifests } = spfxConfig(serve);
      expect(await configure(config)).toBeUndefined();
      expect(config.devServer?.client).toEqual({
        logging: 'none',
        overlay: { warnings: false },
        webSocketURL: { hostname: 'localhost', port: serve.port, protocol: 'wss' }
      });
      expect(manifests.cumulativeManifestProcessor._options).toEqual({});
      expect(heft.lines).toEqual(['Changed client settings of the dev server: logging, overlay']);
    });
  });

  it('uses webSocketURL as it is, next to a port', async () => {
    const port = await freePort();
    await start({ port, client: { webSocketURL: 'wss://tunnel.example.com/ws' } }, async ({ configure }) => {
      const { config } = spfxConfig();
      expect(await configure(config)).toBeUndefined();
      expect(config.devServer).toMatchObject({ port, client: { overlay: false, webSocketURL: 'wss://tunnel.example.com/ws' } });
    });
  });

  describe('ends Heft with exit code 1', () => {
    it.each([['port'], ['client']])('when the port is in use, with the option "%s"', async (option) => {
      const server = createServer();
      await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
      try {
        const { port } = server.address() as AddressInfo;
        await start(option === 'port' ? { port } : { client: { progress: true } }, async ({ heft, configure }) => {
          expect(await configure(spfxConfig(option === 'port' ? {} : { port }).config)).toBe(1);
          expect(heft.lines.at(-1)).toBe(
            `Port ${port} is in use on 127.0.0.1. Stop the program that uses it, which can be another "heft start", or set another "port" in the options of heft-dev-server-plugin in config/heft.json.`
          );
        });
      } finally {
        await new Promise((resolve) => server.close(resolve));
      }
    });

    it("when the project's own file sets another port", async () => {
      const port = await freePort();
      await start({ port }, async ({ heft, hooks, configure }) => {
        const { config } = spfxConfig();
        hooks.onConfigure.tap({ name: 'project', stage: Number.MAX_SAFE_INTEGER }, () => void (config.devServer!.port = 5001));
        expect(await configure(config)).toBe(1);
        expect(heft.lines.at(-1)).toMatch(`"port" option of heft-dev-server-plugin is ${port}, and the project's own webpack changes set devServer.port to 5001.`);
      });
    });

    it('when SPFx has no dev server settings', async () => {
      await start({ port: 5001 }, async ({ heft, configure }) => {
        expect(await configure({})).toBe(1);
        expect(heft.lines.at(-1)).toMatch('"configure-webpack-serve"');
      });
    });

    const breaks: [string, (spfx: ReturnType<typeof spfxConfig>) => void][] = [
      ['the web socket', ({ config }) => (config.devServer!.client = {})],
      ['the query string', ({ config }) => config.plugins!.pop()],
      ['the address in the query string', ({ query }) => query.delete('debugManifestsFile')],
      ['the dev server in the query string', ({ query }) => query.set('debugManifestsFile', 'https://other.example.com:4321/manifests.js')],
      ['a query string that can be read', ({ query }) => query.set('debugManifestsFile', 'manifests.js')],
      ['the dev server in the page that opens', ({ config }) => (config.devServer!.open = 'https://example.com/?debugManifestsFile=https%3A%2F%2Fother.example.com%3A4321%2Fmanifests.js')],
      ['the manifests', ({ config }) => config.plugins!.shift()],
      ['the address in the manifests', ({ manifests }) => (manifests.debugInternalModuleBaseUrls = ['https://cdn.example.com/'])],
      ['the libraries', ({ manifests }) => delete (manifests as { cumulativeManifestProcessor?: object }).cumulativeManifestProcessor]
    ];
    it.each(breaks)('and changes nothing when a version of SPFx does not have %s', async (_what, change) => {
      await start({ port: 5001 }, async ({ heft, configure }) => {
        const spfx = spfxConfig();
        change(spfx);
        const before = JSON.stringify(spfx);
        const queryBefore = spfx.query.toString();
        expect(await configure(spfx.config)).toBe(1);
        expect(heft.lines.at(-1)).toMatch(/^The "port" option .* does not work with this version of SPFx: .* set "port" in config\/serve\.json\.$/);
        expect(JSON.stringify(spfx)).toBe(before);
        expect(spfx.query.toString()).toBe(queryBefore);
      });
    });
  });

  describe('changes nothing', () => {
    it('without options, and names them once', async () => {
      await start(undefined, async ({ heft, configure, hooks }) => {
        const { config } = spfxConfig();
        const before = JSON.stringify(config);
        expect(await configure(config)).toBeUndefined();
        expect(JSON.stringify(config)).toBe(before);
        expect(hooks.onConfigure.isUsed() || hooks.onAfterConfigure.isUsed()).toBe(false);
        await heft.run();
        expect(heft.lines).toEqual(['Changed nothing: set the "port" or "client" option of heft-dev-server-plugin in config/heft.json.']);
        await heft.run();
        expect(heft.lines).toEqual([]);
      });
    });

    it('in a build without the dev server', async () => {
      await start(
        { port: 5001 },
        async ({ heft, hooks }) => {
          expect(hooks.onConfigure.isUsed() || hooks.onAfterConfigure.isUsed()).toBe(false);
          await heft.run();
          expect(heft.lines).toEqual([]);
          expect(heft.verbose).toEqual(['Nothing to do: this plugin changes only "heft start".']);
        },
        false
      );
    });

    it('in a phase without webpack, and says so', async () => {
      await withFakeHeft(new DevServerPlugin(), { port: 5001 }, {}, async (heft) => {
        await heft.run();
        expect(heft.lines).toEqual([expect.stringMatching(/^Nothing to do: this phase has no webpack task/)]);
      });
    });
  });

  describe('the schema for webSocketURL', () => {
    const { pattern } = JSON.parse(readFileSync(new URL('./schemas/heft-dev-server-plugin.schema.json', import.meta.url), 'utf-8')).properties.client.properties.webSocketURL;

    it.each(['wss://tunnel.example.com/ws', 'ws://localhost:8080/ws', 'wss://[::1]:4400/a/ws', 'wss://x.example/@team/ws'])('accepts %s', (url) => {
      expect(url).toMatch(new RegExp(pattern));
      expect(new URL(url)).toMatchObject({ username: '', password: '', search: '' });
    });

    it.each([
      'wss://user:pw@x.example/ws',
      'wss://user@x.example/ws',
      'wss://:pw@x.example/ws',
      'wss:///user:pw@x.example/ws',
      'wss://\\user:pw@x.example/ws',
      'wss:/\t/user:pw@x.example/ws',
      'wss://x.example/ws?token=abc',
      'wss://x.example/ws#abc',
      'wss://x.example',
      'wss://x.example/',
      'https://x.example/ws'
    ])('refuses %j', (url) => {
      expect(url).not.toMatch(new RegExp(pattern));
    });
  });

  it('has every option of the schema in the README', () => {
    const schema = JSON.parse(readFileSync(new URL('./schemas/heft-dev-server-plugin.schema.json', import.meta.url), 'utf-8'));
    const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf-8');
    for (const name of [...Object.keys(schema.properties), ...Object.keys(schema.properties.client.properties)]) {
      expect(readme).toContain(`| \`${name}\` |`);
    }
  });
});
