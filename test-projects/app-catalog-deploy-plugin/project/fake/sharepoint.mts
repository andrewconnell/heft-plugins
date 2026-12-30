import { accessSync, appendFileSync, constants, mkdirSync } from 'node:fs';
import { createServer } from 'node:http';
import { Socket, type AddressInfo } from 'node:net';
import { delimiter, join } from 'node:path';

// Every case loads this file into Heft with NODE_OPTIONS. It makes
// https://contoso.sharepoint.com a server on this computer, puts the fake
// m365 before a real one, refuses every other connection, and writes each
// attempt to temp/fake-calls.txt. A build that tries nothing has no file.

const CALLS = 'temp/fake-calls.txt';
const HOST = 'https://contoso.sharepoint.com';
const FAILING = process.env.FAKE_DEPLOY_STATUS;

if (process.platform === 'win32') throw new Error('This test has no fake m365.cmd, so it could start a real one. Run it on Linux or macOS');

// The fake m365 and the system's own tools. Not the folder of Node.js, where
// npm puts global commands. A fake that cannot be started is skipped, and the
// next m365 would run, so stop unless the fake is the first that can.
const FAKE = join(import.meta.dirname, 'bin/m365');
process.env.PATH = [join(import.meta.dirname, 'bin'), '/usr/bin', '/bin'].join(delimiter);
const first = process.env.PATH.split(delimiter)
  .map((folder) => join(folder, 'm365'))
  .find((file) => {
    try {
      accessSync(file, constants.X_OK);
      return true;
    } catch {
      return false;
    }
  });
if (first !== FAKE) throw new Error(`The fake m365 would not run, but ${first ?? 'none'}. Make fake/bin/m365 executable`);

function note(line: string): void {
  mkdirSync('temp', { recursive: true });
  appendFileSync(CALLS, `${line}\n`);
}

let port: Promise<number> | undefined;
let open = 0;

function start(): Promise<number> {
  return new Promise((resolve) => {
    const server = createServer(async (request, response) => {
      const chunks: Buffer[] = [];
      for await (const chunk of request) chunks.push(chunk as Buffer);
      const body = Buffer.concat(chunks);
      const url = decodeURIComponent(request.url ?? '');
      const isUpload = url.includes('/Add(');
      // A package is a zip file.
      note(`${request.method} ${url} ${isUpload ? `${body.subarray(0, 2)} file` : body}`.trim());

      let status = request.headers.authorization === 'Bearer fake-header.fake-payload.fake-signature' ? 200 : 401;
      let answer: object = {};
      // Many accounts have no access to the root site.
      if (url.startsWith('/_api/')) status = 403;
      else if (url.endsWith('/_api/SP_TenantSettings_Current')) answer = { CorporateCatalogUrl: `${HOST}/sites/appcatalog` };
      else if (url.includes('GetFolderByServerRelativePath')) answer = { Exists: true };
      else if (isUpload) answer = { UniqueId: 'a8b2c5de-1111-4222-8333-444455556666' };
      else if (request.method === 'GET') answer = { IsValidAppPackage: true, Deployed: true, CurrentVersionDeployed: true };
      else if (FAILING) {
        status = Number(FAILING);
        // SharePoint does not do this. It shows that a body is not printed.
        answer = { error: { code: '-1, Failed', message: request.headers.authorization } };
      }
      response.writeHead(status, { 'content-type': 'application/json', connection: 'close' });
      response.end(JSON.stringify(answer));
    });
    server.listen(0, '127.0.0.1', () => {
      server.unref();
      resolve((server.address() as AddressInfo).port);
    });
  });
}

const { fetch } = globalThis;
globalThis.fetch = async (input, init) => {
  const url = String(input);
  if (!url.startsWith(`${HOST}/`)) {
    note(`REFUSED ${url}`);
    throw new Error('The test refused this address');
  }
  open = await (port ??= start());
  return fetch(`http://127.0.0.1:${open}${url.slice(HOST.length)}`, init);
};

const { connect } = Socket.prototype;
Socket.prototype.connect = function (this: Socket, ...args: unknown[]): Socket {
  // Node.js passes on its own list of arguments in a list. A path is a
  // socket between two processes on this computer.
  const [target] = [args[0]].flat() as { host?: string; port?: number; path?: string }[];
  if (!target?.path && (!open || Number(target?.port) !== open)) {
    note(`REFUSED ${target?.host}:${target?.port}`);
    throw new Error('The test refused this connection');
  }
  return Reflect.apply(connect, this, args) as Socket;
} as typeof connect;
