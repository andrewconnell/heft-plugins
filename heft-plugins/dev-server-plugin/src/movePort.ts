import type { Configuration } from 'webpack';

/** The parts of webpack's `devServer` that this plugin reads or changes. */
export interface IDevServer {
  host?: unknown;
  port?: unknown;
  open?: unknown;
  client?: unknown;
}

export function asObject(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : undefined;
}

/** Webpack's task uses the first `devServer` when there is a list of configs. */
export function findDevServer(configs: Configuration[]): IDevServer | undefined {
  for (const config of configs) {
    const devServer = asObject((config as { devServer?: unknown }).devServer);
    if (devServer) return devServer;
  }
  return undefined;
}

function findPlugin(configs: Configuration[], name: string): Record<string, unknown> | undefined {
  return configs.flatMap(({ plugins = [] }) => plugins.map(asObject)).find((plugin) => plugin?.constructor.name === name);
}

const MANIFESTS: string = 'debugManifestsFile';

function portOf({ port, protocol }: URL): number {
  return port === '' ? (/^(https|wss):$/.test(protocol) ? 443 : 80) : Number(port);
}

/**
 * Changes the port in an address of the dev server, and in the address of the
 * debug manifests that a page gets in its query. Other text stays as it is.
 */
function moveUrl(text: string, hosts: Set<string>, from: number, to: number): string {
  if (!URL.canParse(text)) return text;
  const url = new URL(text);
  let moved = false;
  if (hosts.has(url.hostname) && portOf(url) === from) {
    url.port = String(to);
    moved = true;
  }
  const manifests = url.searchParams.get(MANIFESTS);
  const movedManifests = manifests === null ? null : moveUrl(manifests, hosts, from, to);
  if (movedManifests !== null && movedManifests !== manifests) {
    url.searchParams.set(MANIFESTS, movedManifests);
    moved = true;
  }
  return moved ? url.href : text;
}

/**
 * SPFx reads config/serve.json in two places, before any plugin can change
 * what it read, and puts the port in all of these. Returns the old port, or
 * the name of the place that this version of SPFx does not have.
 */
export function movePort(configs: Configuration[], devServer: IDevServer, to: number): { from: number } | { missing: string } {
  const from = Number(devServer.port);
  const client = asObject(devServer.client);
  const socket = asObject(client?.webSocketURL);
  const manifests = asObject(findPlugin(configs, 'ManifestPlugin')?._options);
  const baseUrls: unknown = manifests?.debugInternalModuleBaseUrls;
  const libraries = asObject(asObject(manifests?.cumulativeManifestProcessor)?._options);
  const query = asObject(findPlugin(configs, 'ServeInfoPlugin')?.debugPageUrl)?.searchParams;

  // Calculate everything before the first change: half of the places with the
  // new port would break debugging in a way that is hard to find.
  if (!client || !socket) return { missing: 'devServer.client.webSocketURL' };
  if (!(query instanceof URLSearchParams)) return { missing: 'the query string of the debug page' };
  if (!Array.isArray(baseUrls) || !baseUrls.every((url) => typeof url === 'string')) return { missing: 'the debug manifests' };
  if (!libraries) return { missing: 'the debug manifests of libraries' };

  const host = String(devServer.host).toLowerCase();
  const hosts = new Set(['localhost', host, `[${host}]`, String(socket.hostname).toLowerCase()]);
  const move = (text: string): string => moveUrl(text, hosts, from, to);
  const isMoved = (text: string | null | undefined): text is string => {
    if (!text || !URL.canParse(text)) return false;
    const url = new URL(text);
    return hosts.has(url.hostname) && portOf(url) === to;
  };

  const movedUrls = baseUrls.map(move);
  const [first] = movedUrls;
  if (!isMoved(first)) return { missing: 'the address in the debug manifests' };
  const file = move(query.get(MANIFESTS) ?? '');
  if (!isMoved(file)) return { missing: `"${MANIFESTS}" in the query string of the debug page` };
  const open = typeof devServer.open === 'string' ? move(devServer.open) : undefined;
  if (open?.includes(MANIFESTS) && !(URL.canParse(open) && isMoved(new URL(open).searchParams.get(MANIFESTS)))) {
    return { missing: `"${MANIFESTS}" in the address of the page that opens` };
  }

  devServer.port = to;
  // Microsoft's webpack task puts the host of the certificate in this object.
  devServer.client = { ...client, webSocketURL: { ...socket, port: to } };
  if (open !== undefined) devServer.open = open;
  manifests!.debugInternalModuleBaseUrls = movedUrls;
  // SPFx leaves this one at https://localhost:4321, whatever config/serve.json
  // says. Always https, because SPFx's dev server uses https unless the
  // project changes that, also when config/serve.json has no "https" and
  // SPFx writes http in other places.
  // Nothing here shows whether SPFx still reads this field: its default is
  // not in the options. The test project checks that.
  libraries.baseUrl = `https://${new URL(first).hostname}:${to}`;
  query.set(MANIFESTS, file);
  return { from };
}
