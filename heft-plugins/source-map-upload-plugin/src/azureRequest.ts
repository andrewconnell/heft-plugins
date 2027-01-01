// One request to an Azure service. No part of an answer gets into a message,
// except an id that looks as it should.

const TRIES: number = 4;
/** In seconds. */
const LONGEST_WAIT: number = 60;
const DEFAULT_WAIT: number = 5;
/** In milliseconds. A map can have many megabytes. */
const TIMEOUT: number = 300_000;
/** The other side closed the connection. The upload can have arrived, and the next try then finds it. */
const DROPPED: string[] = ['ECONNRESET', 'EPIPE', 'UND_ERR_SOCKET'];
const GUID: RegExp = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/** The service answered with an error. The message is safe to print. */
export class RefusedError extends Error {
  public constructor(
    message: string,
    public readonly status: number,
    /** The status and the id of the request, for a message. */
    public readonly what: string,
    /** The service's own code. Compare it, and never print it. */
    public readonly code: string,
    /** The tenant that the service wants a token of, if it says so. */
    public readonly tenant: string | undefined
  ) {
    super(message);
  }
}

export interface IRequest {
  method: 'GET' | 'HEAD' | 'PUT';
  /** At an address that the caller has checked, because the token goes there. */
  url: URL;
  token: string;
  headers?: Record<string, string>;
  body?: Buffer<ArrayBuffer>;
}

export interface IAnswer {
  status: number;
  headers: Headers;
  body: Buffer;
}

// The global timer, so that a test can shorten a wait.
const wait = (seconds: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, seconds * 1000));

/** The status and the id of the request. */
export function describe({ status, headers }: Pick<IAnswer, 'status' | 'headers'>): string {
  const id = headers.get('x-ms-request-id') ?? '';
  return `HTTP ${status}${GUID.test(id) ? `, request ${id}` : ''}`;
}

function findTenant(header: string | null): string | undefined {
  const id = /\bauthorization(?:_uri)?="?https:\/\/[^/"\s]+\/([^/"\s,]+)/.exec(header ?? '')?.[1];
  return id && GUID.test(id) ? id : undefined;
}

export async function send({ method, url, token, headers, body }: IRequest, log: (line: string) => void): Promise<IAnswer> {
  for (let attempt = 1; ; attempt++) {
    let response: Response;
    let content: Buffer;
    try {
      response = await fetch(url, {
        method,
        headers: { ...headers, Authorization: `Bearer ${token}` },
        body,
        // Never take the token to another address.
        redirect: 'manual',
        signal: AbortSignal.timeout(TIMEOUT)
      });
      content = Buffer.from(await response.arrayBuffer());
    } catch (error) {
      const { name, cause } = error as { name?: string; cause?: { code?: unknown } };
      const code = String(cause?.code ?? 'no reason given');
      if (DROPPED.includes(code) && attempt < TRIES) {
        log(`${url.origin} dropped the connection (${code}). Trying again in ${DEFAULT_WAIT} seconds`);
        await wait(DEFAULT_WAIT);
        continue;
      }
      if (code === 'ENOTFOUND') throw new Error(`There is no ${url.origin}, or this computer cannot find it (ENOTFOUND).`);
      throw new Error(`The connection to ${url.origin} failed (${name === 'TimeoutError' ? `no answer in ${TIMEOUT / 1000} seconds` : code}).`);
    }
    if (response.ok) return { status: response.status, headers: response.headers, body: content };

    const { status } = response;
    const what = describe(response);
    if (status === 429 || status >= 500) {
      const header = response.headers.get('retry-after') ?? '';
      const seconds = /^\d{1,9}$/.test(header) ? Number(header) : DEFAULT_WAIT;
      if (attempt < TRIES && seconds <= LONGEST_WAIT) {
        log(`${url.origin} is busy (${what}). Trying again in ${seconds} seconds`);
        await wait(seconds);
        continue;
      }
    }
    throw new RefusedError(
      `${url.origin} answered with an error (${what}).`,
      status,
      what,
      response.headers.get('x-ms-error-code') ?? '',
      findTenant(response.headers.get('www-authenticate'))
    );
  }
}
