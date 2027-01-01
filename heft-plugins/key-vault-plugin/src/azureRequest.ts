// One GET request to an Azure service. An answer can hold a secret, so no
// part of one gets into a message, except an id that looks as it should.

const TRIES: number = 4;
/** In seconds. */
const LONGEST_WAIT: number = 60;
const DEFAULT_WAIT: number = 5;
/** In milliseconds. */
const TIMEOUT: number = 30_000;
/** The other side closed the connection. Asking again is safe, as it is a GET. */
const DROPPED: string[] = ['ECONNRESET', 'UND_ERR_SOCKET'];
const GUID: RegExp = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/** The service answered with an error. The message is safe to print. */
export class RefusedError extends Error {
  public constructor(
    message: string,
    public readonly status: number,
    /** The status and the id of the request, for a message. */
    public readonly what: string,
    /** The service's own codes. Compare them, and never print them. */
    public readonly codes: string[],
    /** The tenant that the service wants a token of, if it says so. */
    public readonly tenant: string | undefined
  ) {
    super(message);
  }
}

// The global timer, so that a test can shorten a wait.
const wait = (seconds: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, seconds * 1000));

function parse(text: string): Record<string, unknown> {
  try {
    const value: unknown = JSON.parse(text);
    return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};
  } catch {
    // The reason quotes the text.
    return {};
  }
}

/**
 * Azure puts the precise code in an error inside the error. App Configuration
 * sends "problem details" instead (RFC 9457), with an address as its code.
 */
function findCodes(body: Record<string, unknown>): string[] {
  const codes: string[] = typeof body.type === 'string' ? [body.type] : [];
  let error = body.error as { code?: unknown; innererror?: unknown } | undefined;
  for (let depth = 0; depth < 5 && typeof error === 'object' && error !== null; depth++) {
    if (typeof error.code === 'string') codes.push(error.code);
    error = error.innererror as typeof error;
  }
  return codes;
}

function findTenant(header: string | null): string | undefined {
  const id = /\bauthorization(?:_uri)?="?https:\/\/[^/"\s]+\/([^/"\s,]+)/.exec(header ?? '')?.[1];
  return id && GUID.test(id) ? id : undefined;
}

/**
 * Returns the body of the answer. `url` must be at an address that the
 * caller has checked, because the token goes there.
 */
export async function getJson(
  url: URL,
  token: string,
  log: (line: string) => void,
  accept: string = 'application/json'
): Promise<Record<string, unknown>> {
  for (let attempt = 1; ; attempt++) {
    let response: Response;
    let text: string;
    try {
      response = await fetch(url, {
        headers: { Authorization: `Bearer ${token}`, Accept: accept },
        // Never take the token to another address.
        redirect: 'manual',
        signal: AbortSignal.timeout(TIMEOUT)
      });
      text = await response.text();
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
    if (response.ok) return parse(text);

    const { status, headers } = response;
    const id = headers.get('x-ms-request-id') ?? '';
    const what = `HTTP ${status}${GUID.test(id) ? `, request ${id}` : ''}`;
    if (status === 429 || status >= 500) {
      const header = headers.get('retry-after') ?? '';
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
      findCodes(parse(text)),
      findTenant(headers.get('www-authenticate'))
    );
  }
}
