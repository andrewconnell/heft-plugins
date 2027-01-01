import type { Configuration } from 'webpack';

// What SPFx 1.22 to 1.24 puts in the webpack config for `heft start`. The
// test project in test-projects/dev-server-plugin runs the real one.

class ManifestPlugin {
  public _options: { debugInternalModuleBaseUrls: string[]; cumulativeManifestProcessor: { _options: { baseUrl?: string } } };
  public constructor(baseUrl: string) {
    this._options = { debugInternalModuleBaseUrls: [baseUrl], cumulativeManifestProcessor: { _options: {} } };
  }
}

class ServeInfoPlugin {
  public debugPageUrl: { searchParams: URLSearchParams };
  public constructor(searchParams: URLSearchParams) {
    this.debugPageUrl = { searchParams };
  }
}

export interface ISpfxConfig {
  config: Configuration & { devServer?: Record<string, unknown> };
  manifests: ManifestPlugin['_options'];
  query: URLSearchParams;
}

export interface IServeJson {
  port?: number;
  hostname?: string;
  ipAddress?: string;
  page?: string;
  /** SPFx writes http:// addresses without it, and serves with https all the same. */
  https?: boolean;
}

/** Like SPFx's updateServeConfigAsync and WebpackConfigurationGenerator. */
export function spfxConfig({ port = 4321, hostname, ipAddress, page = 'https://example.com/_layouts/workbench.aspx', https = true }: IServeJson = {}): ISpfxConfig {
  const host = hostname ?? ipAddress ?? 'localhost';
  const protocol = https ? 'https' : 'http';
  const query = new URLSearchParams({ debugManifestsFile: `${protocol}://${host}:${port}/temp/build/manifests.js`, debug: 'true', noredir: 'true' });
  const url = new URL(page);
  url.search = query.toString();
  const manifestPlugin = new ManifestPlugin(`${protocol}://${hostname ?? 'localhost'}:${port}/dist/`);
  const config = {
    plugins: [manifestPlugin, new ServeInfoPlugin(query)],
    devServer: {
      host,
      port,
      hot: true,
      open: url.href,
      client: { overlay: false, webSocketURL: { hostname: host, port, protocol: 'wss' } }
    }
  } as unknown as ISpfxConfig['config'];
  return { config, manifests: manifestPlugin._options, query };
}
