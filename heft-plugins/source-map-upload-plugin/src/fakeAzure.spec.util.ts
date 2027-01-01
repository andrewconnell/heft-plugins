import { createHash } from 'node:crypto';
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type IncomingMessage } from 'node:http';
import { Socket, type AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import { runInThisContext } from 'node:vm';

// A stand-in for Azure Blob Storage and for the Azure CLI. The plugin has no
// switch for tests, which a user could turn on by accident. Instead, `fetch`
// takes requests for the account to a server on this computer, `az` can only be
// the fake one, and every other connection is refused and written down.

export const ACCOUNT: string = 'https://contoso.blob.core.windows.net';
export const CONTAINER: string = 'source-maps';
/** In the text of each error. No message may have it. */
export const ANSWER: string = 'text-of-an-answer';
export const TOKEN: string = 'fake-header.fake-payload.fake-signature';
export const REQUEST_ID: string = 'a8b2c5de-1111-4222-8333-444455556666';
/** Where a virtual machine in Azure gives tokens. Azure Identity asks there. */
export const METADATA: string = '169.254.169.254';

export interface IFakeRequest {
  /** The address that the plugin asked for. */
  url: string;
  method: string;
  body: Buffer;
  headers: IncomingMessage['headers'];
}

export interface IFakeAnswer {
  status?: number;
  headers?: Record<string, string>;
  body?: string | Buffer;
  /** Closes the connection without an answer. */
  hangUp?: boolean;
}

export interface IFakeAzure {
  requests: IFakeRequest[];
  /** What is in the container, by address. */
  blobs: Map<string, Buffer>;
  /** What `az` was run with, one line for each time. */
  commands(): string[];
  /** The hosts that something tried to reach, and could not. */
  refused: string[];
  /** The waits before another try, in seconds. The fake does not wait. */
  waits: number[];
}

export interface IFakeAzureSetup {
  /** What is in the container before the build, by address. */
  blobs?: Map<string, Buffer>;
  /** Who can read the container. Private when left out. */
  access?: 'blob' | 'container';
  /** Answers a request, or returns nothing for the normal answer. */
  answer?: (request: IFakeRequest, count: number) => IFakeAnswer | undefined;
  /** The body of the `az` shell script. `null`: it is not installed. */
  az?: string | null;
  /** The address that the account has. */
  account?: string;
  /** More environment variables. */
  env?: Record<string, string>;
}

export const azAnswer = (token: string): string =>
  `echo '{ "accessToken": "${token}", "expires_on": ${Math.floor(Date.now() / 1000) + 3600}, "tokenType": "Bearer" }'`;

export async function withFakeAzure(
  { blobs = new Map(), access, answer, az = azAnswer(TOKEN), account = ACCOUNT, env = {} }: IFakeAzureSetup,
  use: (azure: IFakeAzure) => Promise<void>
): Promise<void> {
  const bin = mkdtempSync(path.join(tmpdir(), 'fake-az-'));
  const calls = path.join(bin, 'calls.txt');
  if (az !== null) {
    writeFileSync(path.join(bin, 'az'), `#!/bin/sh\necho "$*" >> '${calls}'\n${az}\n`);
    chmodSync(path.join(bin, 'az'), 0o755);
  }

  const requests: IFakeRequest[] = [];
  const refused: string[] = [];
  const waits: number[] = [];
  const store = ({ method, url, headers, body }: IFakeRequest): IFakeAnswer => {
    const refuse = (status: number, code: string): IFakeAnswer => ({
      status,
      headers: { 'x-ms-error-code': code },
      body: `<Error><Code>${code}</Code><Message>${ANSWER}</Message></Error>`
    });
    if (headers.authorization !== `Bearer ${TOKEN}`) return refuse(401, 'InvalidAuthenticationInfo');
    if (method === 'HEAD') {
      if (url !== `${account}/${CONTAINER}?restype=container`) return refuse(404, 'ContainerNotFound');
      return { headers: { 'x-ms-version': headers['x-ms-version'] as string, ...(access && { 'x-ms-blob-public-access': access }) } };
    }
    if (method === 'GET') return blobs.has(url) ? { body: blobs.get(url) } : refuse(404, 'BlobNotFound');
    if (blobs.has(url)) return refuse(409, 'BlobAlreadyExists');
    if (headers['content-md5'] !== createHash('md5').update(body).digest('base64')) return refuse(400, 'Md5Mismatch');
    blobs.set(url, body);
    return { status: 201, headers: { 'x-ms-version': headers['x-ms-version'] as string } };
  };
  const server = createServer((message, response) => {
    const chunks: Buffer[] = [];
    message.on('data', (chunk: Buffer) => chunks.push(chunk));
    message.on('end', () => {
      const request = { url: `${account}${message.url}`, method: message.method!, headers: message.headers, body: Buffer.concat(chunks) };
      requests.push(request);
      const { status = 200, headers = {}, body = '', hangUp } = answer?.(request, requests.length) ?? store(request);
      if (hangUp) {
        message.socket.destroy();
        return;
      }
      response.writeHead(status, { 'x-ms-request-id': REQUEST_ID, ...headers });
      response.end(body);
    });
  });

  const { fetch, setTimeout } = globalThis;
  const { connect } = Socket.prototype;
  // noRealAzure.spec.util.ts put it there.
  const realConnect = (Socket.prototype as unknown as Record<symbol, typeof connect>)[Symbol.for('the real connect')];
  let port = 0;
  Socket.prototype.connect = function (this: Socket, ...args: unknown[]): Socket {
    // Node.js passes on its own list of arguments in a list.
    const [target] = [args[0]].flat() as { host?: string; hostname?: string; port?: number }[];
    const host = target?.hostname ?? target?.host ?? 'nowhere';
    if (host === '127.0.0.1' && Number(target.port) === port) return Reflect.apply(realConnect, this, args) as Socket;
    refused.push(host);
    process.nextTick(() => this.destroy(Object.assign(new Error('The test refused this connection'), { code: 'ECONNREFUSED' })));
    return this;
  } as typeof connect;
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  ({ port } = server.address() as AddressInfo);

  globalThis.fetch = (input, init) => {
    const url = String(input);
    if (url.startsWith(`${account}/`)) return fetch(`http://127.0.0.1:${port}${url.slice(account.length)}`, init);
    // Goes on to the refusal above.
    return fetch(input, init);
  };
  globalThis.setTimeout = ((callback: () => void, delay: number = 0, ...rest: []) => {
    // Nothing but the plugin waits for whole seconds here. Timeouts of
    // Azure Identity and of Node.js are not made with this timer, or are
    // cleared before they end.
    if (new Error().stack?.includes('azureRequest')) {
      waits.push(delay / 1000);
      return setTimeout(callback, 0);
    }
    return setTimeout(callback, delay, ...rest);
  }) as typeof setTimeout;

  // `az` is started with the real environment, and the plugin sees Jest's.
  const both = [runInThisContext('process.env') as NodeJS.ProcessEnv, process.env];
  const saved = both.map((each) => ({ ...each }));
  for (const each of both) Object.assign(each, { PATH: bin, ...env });
  try {
    await use({ requests, blobs, refused, waits, commands: () => (existsSync(calls) ? readFileSync(calls, 'utf8').trim().split('\n') : []) });
  } finally {
    both.forEach((each, index) => {
      for (const name of Object.keys(each)) if (!Object.hasOwn(saved[index], name)) delete each[name];
      Object.assign(each, saved[index]);
    });
    globalThis.fetch = fetch;
    globalThis.setTimeout = setTimeout;
    Socket.prototype.connect = connect;
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    rmSync(bin, { recursive: true });
  }
}
