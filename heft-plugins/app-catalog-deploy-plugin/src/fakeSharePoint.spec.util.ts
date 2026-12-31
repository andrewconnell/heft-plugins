import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type IncomingMessage } from 'node:http';
import { Socket, type AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import * as path from 'node:path';

// A stand-in for SharePoint and for the CLI for Microsoft 365. While it is
// used, `m365` can only be the fake one, https://contoso.sharepoint.com is a
// server on this computer, and every other connection is refused.

export const HOST: string = 'https://contoso.sharepoint.com';
export const TOKEN: string = 'fake-header.fake-payload.fake-signature';
export const APP_ID: string = 'a8b2c5de-1111-4222-8333-444455556666';

export interface IFakeRequest {
  method: string;
  url: string;
  headers: IncomingMessage['headers'];
  body: Buffer;
}

export interface IFakeAnswer {
  status?: number;
  headers?: Record<string, string>;
  body?: unknown;
  /** Closes the connection without an answer. */
  hangUp?: boolean;
}

export interface IFakeSharePoint {
  requests: IFakeRequest[];
  /** What the plugin ran `m365` with, one line for each time. */
  commands(): string[];
  /** How often the plugin waited 5 seconds. The fake does not wait. */
  shortened(): number;
}

export interface IFakeSharePointSetup {
  /** Answers a request, or returns nothing for the normal answer. */
  answer?: (request: IFakeRequest, count: number) => IFakeAnswer | undefined;
  /** The body of the `m365` shell script. `null`: it is not installed. */
  m365?: string | null;
  tenantCatalog?: string | null;
}

function normalAnswer({ url }: IFakeRequest, tenantCatalog: string | null): IFakeAnswer {
  // Many accounts have no access to the root site.
  if (url.startsWith('/_api/')) return { status: 403, body: {} };
  if (url.endsWith('/_api/SP_TenantSettings_Current')) return { body: { CorporateCatalogUrl: tenantCatalog } };
  if (url.includes('GetFolderByServerRelativePath')) return { body: { Exists: true } };
  if (url.includes('/Add(')) return { body: { UniqueId: APP_ID } };
  if (url.endsWith('/Deploy')) return { body: { 'odata.null': true } };
  if (url.endsWith(`GetById('${APP_ID}')`)) return { body: { IsValidAppPackage: true, Deployed: true, CurrentVersionDeployed: true } };
  return { status: 404, body: {} };
}

export async function withFakeSharePoint(
  { answer, m365 = `echo '${TOKEN}'`, tenantCatalog = `${HOST}/sites/appcatalog` }: IFakeSharePointSetup,
  use: (sharePoint: IFakeSharePoint) => Promise<void>
): Promise<void> {
  const bin = mkdtempSync(path.join(tmpdir(), 'fake-m365-'));
  const calls = path.join(bin, 'calls.txt');
  if (m365 !== null) {
    writeFileSync(path.join(bin, 'm365'), `#!/bin/sh\necho "$*" >> '${calls}'\n${m365}\n`);
    chmodSync(path.join(bin, 'm365'), 0o755);
  }

  const requests: IFakeRequest[] = [];
  const refused: string[] = [];
  const server = createServer(async (message, response) => {
    const chunks: Buffer[] = [];
    for await (const chunk of message) chunks.push(chunk as Buffer);
    const { method = '', url = '', headers } = message;
    const request = { method, url, headers, body: Buffer.concat(chunks) };
    requests.push(request);
    const { status = 200, headers: extra = {}, body, hangUp } = answer?.(request, requests.length) ?? normalAnswer(request, tenantCatalog);
    if (hangUp) {
      message.socket.destroy();
      return;
    }
    response.writeHead(status, { 'content-type': 'application/json', ...extra });
    response.end(typeof body === 'string' ? body : JSON.stringify(body ?? {}));
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;

  const { fetch, setTimeout } = globalThis;
  const { connect } = Socket.prototype;
  const { PATH } = process.env;
  // Only the fake. noRealCli.spec.util.ts has taken the real PATH away.
  process.env.PATH = bin;
  let shortened = 0;
  globalThis.setTimeout = ((callback: () => void, delay?: number) => {
    if (delay !== 5000) return setTimeout(callback, delay);
    shortened++;
    return setTimeout(callback, 0);
  }) as typeof setTimeout;
  globalThis.fetch = (input, init) => {
    const url = String(input);
    if (url.startsWith(`${HOST}/`)) return fetch(`http://127.0.0.1:${port}${url.slice(HOST.length)}`, init);
    refused.push(url);
    return Promise.reject(new Error('The test refused this address'));
  };
  Socket.prototype.connect = function (this: Socket, ...args: unknown[]): Socket {
    // Node.js passes on its own list of arguments in a list.
    const [target] = [args[0]].flat() as { host?: string; hostname?: string; port?: number }[];
    if ((target?.hostname ?? target?.host) !== '127.0.0.1' || Number(target.port) !== port) {
      refused.push(JSON.stringify(target?.host));
      throw new Error('The test refused this connection');
    }
    return Reflect.apply(connect, this, args) as Socket;
  } as typeof connect;

  try {
    const commands = (): string[] => (existsSync(calls) ? readFileSync(calls, 'utf8').trim().split('\n') : []);
    await use({ requests, commands, shortened: () => shortened });
    if (refused.length > 0) throw new Error(`The plugin tried to reach ${refused.join(', ')}`);
  } finally {
    globalThis.fetch = fetch;
    globalThis.setTimeout = setTimeout;
    Socket.prototype.connect = connect;
    process.env.PATH = PATH;
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    rmSync(bin, { recursive: true });
  }
}
