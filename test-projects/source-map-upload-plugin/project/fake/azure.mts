import { accessSync, appendFileSync, constants, existsSync, globSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { Socket, type AddressInfo } from 'node:net';
import { basename, delimiter, join, resolve } from 'node:path';

// Every case loads this file into Heft with NODE_OPTIONS. It makes
// https://contoso.blob.core.windows.net a server on this computer, puts a fake
// before each command that Azure Identity can start, takes away the home
// folder with its sign-ins, refuses every other connection, and writes each
// attempt to temp/fake-calls.txt. A build that tries nothing has no file.
// When Heft ends, it prints what is in the output. The plugin itself has no
// switch for this.

const CALLS = resolve('temp/fake-calls.txt');
const ACCOUNT = 'https://contoso.blob.core.windows.net';
const BLOBS = resolve('temp/fake-blobs');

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
  if (/^(AZURE|MSI|IDENTITY|IMDS|ARC|HTTPS?_PROXY|ALL_PROXY)/i.test(name) && !['AZURE_TOKEN_CREDENTIALS', 'AZURE_LOG_LEVEL'].includes(name)) {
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
      const chunks: Buffer[] = [];
      request.on('data', (chunk: Buffer) => chunks.push(chunk));
      request.on('end', () => {
        const answer = (status: number, headers: Record<string, string> = {}): void => {
          response.writeHead(status, { 'x-ms-version': '2021-12-02', ...headers, connection: 'close' });
          response.end(status < 400 ? '' : 'text-of-an-answer');
        };
        if (request.headers.authorization !== 'Bearer fake-header.fake-payload.fake-signature') return answer(401);
        if (!/^\/source-maps[/?]/.test(url)) return answer(404, { 'x-ms-error-code': 'ContainerNotFound' });
        if (request.method === 'HEAD') {
          return answer(200, process.env.FAKE_BLOB === 'public' ? { 'x-ms-blob-public-access': 'blob' } : {});
        }
        if (process.env.FAKE_BLOB === 'refused') return answer(403, { 'x-ms-error-code': 'AuthorizationPermissionMismatch' });
        mkdirSync(BLOBS, { recursive: true });
        writeFileSync(join(BLOBS, basename(url)), Buffer.concat(chunks));
        answer(201);
      });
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
  if (!url.startsWith(`${ACCOUNT}/`)) {
    note(`REFUSED ${url}`);
    throw new Error('The test refused this address');
  }
  open = await (port ??= start());
  return fetch(`http://127.0.0.1:${open}${url.slice(ACCOUNT.length)}`, init);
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

// Only in Heft itself, and not in a process that it starts.
if (/[\\/]heft(?:\.js)?$/.test(process.argv[1] ?? '')) {
  process.on('exit', () => {
    const count = (folder: string): number => globSync(`${folder}/**/*.map`).length;
    const maps = count('dist');
    console.log(`fake: dist has ${maps} map${maps === 1 ? '' : 's'}, release has ${count('release')}, and the container got ${count(BLOBS)}`);
    for (const map of globSync(`${BLOBS}/*.map`)) {
      const isFor = existsSync(join('release/assets', basename(map, '.map'))) && JSON.parse(readFileSync(map, 'utf8')).sourcesContent.length > 0;
      if (isFor) console.log('fake: the map in the container is for a bundle in release');
    }
    for (const file of globSync('sharepoint/solution/*.sppkg')) {
      // The names in a zip file are not compressed.
      const text = readFileSync(file, 'latin1');
      const has = (pattern: RegExp): boolean => pattern.test(text);
      if (has(/hello-world-web-part_\w+\.js/)) console.log(`fake: the package has the bundle, and ${has(/\.js\.map/) ? 'a' : 'no'} map`);
    }
  });
}
