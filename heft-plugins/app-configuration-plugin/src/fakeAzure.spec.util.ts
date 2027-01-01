import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type IncomingMessage } from 'node:http';
import { Socket, type AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import { runInThisContext } from 'node:vm';

// A stand-in for Azure Key Vault and for the Azure CLI. The plugin has no
// switch for tests, which a user could turn on by accident. Instead, `fetch`
// takes requests for the vault to a server on this computer, `az` can only be
// the fake one, and every other connection is refused and written down.
// A plugin for another service gives its address as `vault`, and every `answer`.

export const VAULT: string = 'https://contoso.vault.azure.net';
export const TOKEN: string = 'fake-header.fake-payload.fake-signature';
export const REQUEST_ID: string = 'a8b2c5de-1111-4222-8333-444455556666';
/** Where a virtual machine in Azure gives tokens. Azure Identity asks there. */
export const METADATA: string = '169.254.169.254';

export interface IFakeRequest {
  /** The address that the plugin asked for. */
  url: string;
  headers: IncomingMessage['headers'];
}

export interface IFakeAnswer {
  status?: number;
  headers?: Record<string, string>;
  body?: unknown;
  /** Closes the connection without an answer. */
  hangUp?: boolean;
}

export interface IFakeAzure {
  requests: IFakeRequest[];
  /** What `az` was run with, one line for each time. */
  commands(): string[];
  /** The hosts that something tried to reach, and could not. */
  refused: string[];
  /** The waits before another try, in seconds. The fake does not wait. */
  waits: number[];
}

export interface IFakeAzureSetup {
  /** The secrets in the vault. */
  secrets?: Record<string, unknown>;
  /** Answers a request, or returns nothing for the normal answer. */
  answer?: (request: IFakeRequest, count: number) => IFakeAnswer | undefined;
  /** The body of the `az` shell script. `null`: it is not installed. */
  az?: string | null;
  /** The address that the vault has. */
  vault?: string;
  /** More environment variables. */
  env?: Record<string, string>;
}

export const azAnswer = (token: string): string =>
  `echo '{ "accessToken": "${token}", "expires_on": ${Math.floor(Date.now() / 1000) + 3600}, "tokenType": "Bearer" }'`;

export async function withFakeAzure(
  { secrets = {}, answer, az = azAnswer(TOKEN), vault = VAULT, env = {} }: IFakeAzureSetup,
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
  const server = createServer((message, response) => {
    const request = { url: `${vault}${message.url}`, headers: message.headers };
    requests.push(request);
    const name = new URL(request.url).pathname.replace('/secrets/', '');
    const normal: IFakeAnswer = Object.hasOwn(secrets, name)
      ? { body: { value: secrets[name], id: `${vault}/secrets/${name}/1`, attributes: { enabled: true } } }
      : { status: 404, body: { error: { code: 'SecretNotFound', message: `A secret with (name/id) ${name} was not found in this key vault.` } } };
    const { status = 200, headers = {}, body, hangUp } = answer?.(request, requests.length) ?? normal;
    if (hangUp) {
      message.socket.destroy();
      return;
    }
    response.writeHead(status, { 'content-type': 'application/json', 'x-ms-request-id': REQUEST_ID, ...headers });
    response.end(typeof body === 'string' ? body : JSON.stringify(body ?? {}));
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
    if (url.startsWith(`${vault}/`)) return fetch(`http://127.0.0.1:${port}${url.slice(vault.length)}`, init);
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
    await use({ requests, refused, waits, commands: () => (existsSync(calls) ? readFileSync(calls, 'utf8').trim().split('\n') : []) });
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
