import { lookup } from 'node:dns/promises';
import { connect, createServer } from 'node:net';
import { networkInterfaces } from 'node:os';

const LOOPBACK: string[] = ['127.0.0.1', '::1'];
const CONNECT_TIMEOUT: number = 1000;

/** The addresses at which a browser or the dev server could meet another program. */
async function addressesOf(host: string | undefined): Promise<string[]> {
  // A browser tries both for "localhost", and the dev server uses only one.
  if (host === 'localhost') return LOOPBACK;
  if (host === undefined || host === '0.0.0.0' || host === '::') return [host ?? '::', ...LOOPBACK];
  // Names of webpack-dev-server for the address in the local network.
  if (/^local-ip(v[46])?$/.test(host)) {
    return Object.values(networkInterfaces()).flatMap((list = []) => list.filter((one) => !one.internal && !one.scopeid).map((one) => one.address));
  }
  // An unknown name is for the dev server to report.
  return lookup(host, { all: true }).then(
    (list) => list.map(({ address }) => address),
    () => []
  );
}

/** Whether a program answers. Binding alone misses one that uses every address, such as on macOS. */
function answers(host: string, port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = connect({ host, port });
    const finish = (result: boolean): void => {
      socket.destroy();
      resolve(result);
    };
    socket.setTimeout(CONNECT_TIMEOUT, () => finish(false));
    socket.once('connect', () => finish(true));
    socket.once('error', () => finish(false));
  });
}

/** The code of the error when the port cannot be used. */
function tryListen(host: string, port: number): Promise<string | undefined> {
  return new Promise((resolve) => {
    const server = createServer();
    server.once('error', (error: NodeJS.ErrnoException) => resolve(error.code));
    server.listen({ host, port, exclusive: true }, () => server.close(() => resolve(undefined)));
  });
}

export interface IPortProblem {
  address: string;
  reason: 'in use' | 'not allowed';
}

/** Says why the dev server cannot have the port, or nothing when it can. */
export async function findPortProblem(host: string | undefined, port: number): Promise<IPortProblem | undefined> {
  for (const address of await addressesOf(host)) {
    // "::" and "0.0.0.0" are not addresses to connect to.
    if (address !== '::' && address !== '0.0.0.0' && (await answers(address, port))) return { address, reason: 'in use' };
    // Other codes say that this computer does not have the address, such as
    // without IPv6.
    const code = await tryListen(address, port);
    if (code === 'EADDRINUSE') return { address, reason: 'in use' };
    if (code === 'EACCES') return { address, reason: 'not allowed' };
  }
  return undefined;
}
