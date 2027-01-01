import { createServer, type AddressInfo, type Server } from 'node:net';
import { findPortProblem } from './portInUse.js';

const servers: Server[] = [];

/** Starts a real server on a free port, and returns the port. */
async function hold(host: string): Promise<number> {
  const server = createServer();
  servers.push(server);
  await new Promise<void>((resolve, reject) => server.once('error', reject).listen({ host, port: 0 }, resolve));
  return (server.address() as AddressInfo).port;
}

async function release(): Promise<void> {
  for (const server of servers.splice(0)) await new Promise((resolve) => server.close(resolve));
}

const hasIPv6 = await hold('::1').then(
  () => true,
  () => false
);
await release();

describe('findPortProblem', () => {
  afterEach(release);

  it.each(['localhost', '127.0.0.1', '0.0.0.0', undefined, 'local-ip'])('finds nothing for a free port on %s, and leaves it free', async (host) => {
    const port = await hold('127.0.0.1');
    await release();
    expect(await findPortProblem(host, port)).toBeUndefined();
    expect(await findPortProblem(host, port)).toBeUndefined();
  });

  it.each(['localhost', '127.0.0.1', '0.0.0.0', undefined])('finds a program on 127.0.0.1 for the host %s', async (host) => {
    const port = await hold('127.0.0.1');
    expect(await findPortProblem(host, port)).toMatchObject({ reason: 'in use' });
  });

  it('finds a program that uses every address', async () => {
    const port = await hold('0.0.0.0');
    expect(await findPortProblem('localhost', port)).toEqual({ address: '127.0.0.1', reason: 'in use' });
  });

  (hasIPv6 ? it : it.skip)('finds a program on ::1 for localhost, and not for 127.0.0.1', async () => {
    const port = await hold('::1');
    expect(await findPortProblem('localhost', port)).toEqual({ address: '::1', reason: 'in use' });
    expect(await findPortProblem('127.0.0.1', port)).toBeUndefined();
  });

  it('leaves a host without an address to the dev server', async () => {
    expect(await findPortProblem('no-such-host.invalid', 47999)).toBeUndefined();
  });
});
