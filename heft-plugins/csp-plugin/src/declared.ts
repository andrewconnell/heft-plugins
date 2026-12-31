// One entry of the "declared" option: a source as Content Security Policy
// and SharePoint's list have it, without a path.
const SOURCE: RegExp = /^(?:(https?):\/\/)?(\*\.)?((?:[\p{L}\p{N}_-]+\.)*[\p{L}\p{N}_-]+)(?::(\d+))?\/?$/iu;

export interface IDeclared {
  /** The entry as it is in the option. */
  text: string;
  covers(origin: string): boolean;
}

/** Reads one entry. Throws an error that says what is wrong with it. */
export function readDeclared(text: string): IDeclared {
  const fail = (reason: string): Error =>
    new Error(
      `The "declared" option has "${text}", ${reason}. ` +
        'In config/heft.json, use origins such as "https://cdn.example.com", "cdn.example.com" or "*.example.com".'
    );
  if (/^(?:https?:\/\/)?[^/?#]+\/[^/]|[?#]/i.test(text)) throw fail('which has more than an origin. The plugin compares origins, and not paths');
  const match = SOURCE.exec(text);
  if (!match) throw fail('which is not an origin');
  const [, scheme = 'https', wildcard, name = '', port = ''] = match;
  // SharePoint Online refuses these too.
  if (wildcard && !name.includes('.')) throw fail('which allows too much. SharePoint Online does not accept it');

  let url: URL;
  try {
    url = new URL(`${scheme.toLowerCase()}://${name}${port && `:${port}`}`);
  } catch {
    throw fail('which is not an origin');
  }
  return {
    text,
    covers: (origin) => {
      const { protocol, hostname, port: actualPort } = new URL(origin);
      // Browsers let http:// allow https:// too, and not the other way.
      if (protocol !== url.protocol && protocol !== 'https:') return false;
      if (actualPort !== url.port) return false;
      return wildcard ? hostname.endsWith(`.${url.hostname}`) : hostname === url.hostname;
    }
  };
}
