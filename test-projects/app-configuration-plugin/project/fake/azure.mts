import { accessSync, appendFileSync, constants, mkdirSync } from 'node:fs';
import { createServer } from 'node:http';
import { Socket, type AddressInfo } from 'node:net';
import { delimiter, join, resolve } from 'node:path';

// Every case loads this file into Heft with NODE_OPTIONS. It makes
// https://contoso.azconfig.io a server on this computer, puts a fake
// before each command that Azure Identity can start, takes away the home
// folder with its sign-ins, refuses every other connection, and writes each
// attempt to temp/fake-calls.txt. A build that tries nothing has no file.
// The plugin itself has no switch for this.

const CALLS = resolve('temp/fake-calls.txt');
const STORE = 'https://contoso.azconfig.io';
const VALUE = 'not-a-real-value';
/** By the key and label of the address. */
const SETTINGS: Record<string, { value: string; content_type?: string }> = {
  'Api%3AUrl%2Fv1': { value: VALUE },
  'Api%3AUrl%2Fv1&label=prod': { value: `${VALUE}-for-prod` },
  Password: {
    value: `{"uri":"https://contoso.vault.azure.net/secrets/${VALUE}"}`,
    content_type: 'application/vnd.microsoft.appconfig.keyvaultref+json;charset=utf-8',
  },
};

if (process.platform === 'win32') throw new Error('This test has no fake az.cmd, so it could start a real one. Run it on Linux or macOS');

// The fakes and the system's own tools. A fake that cannot be started is
// skipped, and the next command with that name would run, so stop unless
// each fake is the first that can.
const BIN = join(import.meta.dirname, 'bin');
process.env.PATH = [BIN, '/usr/bin', '/bin'].join(delimiter);
for (const command of ['az', 'azd', 'pwsh', 'powershell']) {
  const first = process.env.PATH.split(delimiter)
    .map((folder) => join(folder, command))
    .find((file) => {
      try {
        accessSync(file, constants.X_OK);
        return true;
      } catch {
        return false;
      }
    });
  if (first !== join(BIN, command)) throw new Error(`The fake ${command} would not run, but ${first ?? 'none'}. Make fake/bin/${command} executable`);
}
for (const name of Object.keys(process.env)) {
  if (/^(AZURE|MSI|IDENTITY|IMDS|ARC|HTTPS?_PROXY|ALL_PROXY)/i.test(name) && name !== 'AZURE_TOKEN_CREDENTIALS') {
    delete process.env[name];
  }
}
const HOME = resolve('temp/empty-home');
mkdirSync(HOME, { recursive: true });
Object.assign(process.env, { HOME, AZURE_CONFIG_DIR: HOME, FAKE_CALLS: CALLS });

function note(line: string): void {
  mkdirSync('temp', { recursive: true });
  appendFileSync(CALLS, `${line}\n`);
}

let port: Promise<number> | undefined;
let open = 0;

function start(): Promise<number> {
  return new Promise((resolve) => {
    const server = createServer((request, response) => {
      const url = request.url ?? '';
      note(`${request.method} ${url}`);
      const [, key, label = ''] = /^\/kv\/([^/?]+)\?api-version=2024-09-01(&label=[^&]+)?$/.exec(url) ?? [];
      const setting = SETTINGS[`${key}${label}`];
      const isSignedIn = request.headers.authorization === 'Bearer fake-header.fake-payload.fake-signature';
      response.writeHead(!isSignedIn ? 401 : setting ? 200 : 404, {
        'content-type': 'application/vnd.microsoft.appconfig.kv+json; charset=utf-8',
        connection: 'close',
      });
      response.end(isSignedIn && setting ? JSON.stringify(setting) : '');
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
  if (!url.startsWith(`${STORE}/`)) {
    note(`REFUSED ${url}`);
    throw new Error('The test refused this address');
  }
  open = await (port ??= start());
  return fetch(`http://127.0.0.1:${open}${url.slice(STORE.length)}`, init);
};

const { connect } = Socket.prototype;
Socket.prototype.connect = function (this: Socket, ...args: unknown[]): Socket {
  // Node.js passes on its own list of arguments in a list. A path is a
  // socket between two processes on this computer.
  const [target] = [args[0]].flat() as { host?: string; port?: number; path?: string }[];
  if (target?.path || (open && Number(target?.port) === open)) return Reflect.apply(connect, this, args) as Socket;
  note(`REFUSED ${target?.host}:${target?.port}`);
  process.nextTick(() => this.destroy(Object.assign(new Error('The test refused this connection'), { code: 'ECONNREFUSED' })));
  return this;
} as typeof connect;
