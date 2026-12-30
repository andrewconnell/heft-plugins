// The last line of a bundle, which tells the browser where the map is.
const COMMENT: RegExp = /\s*(?:\/\/[#@]\s*sourceMappingURL=[^\r\n]*|\/\*[#@]\s*sourceMappingURL=[^*]*\*\/)\s*$/;

// Bundles are large, and the comment is at the end.
const TAIL: number = 8192;

function split(text: string): { code: string; comment: string } {
  const start = Math.max(0, text.length - TAIL);
  const comment = COMMENT.exec(text.slice(start))?.[0] ?? '';
  return { code: text.slice(0, text.length - comment.length), comment };
}

/** Whether a bundle says where its map is. */
export function hasComment(text: string): boolean {
  return split(text).comment !== '';
}

/** Makes a bundle point to `url`, in place of what it points to now. */
export function setComment(file: string, text: string, url: string): string {
  const comment = `# sourceMappingURL=${url}`;
  return `${split(text).code}\n${file.endsWith('.css') ? `/*${comment} */` : `//${comment}`}`;
}

/** The address of a file in a folder. Without a folder, relative to it. */
export function urlOf(file: string, folder: string = ''): string {
  return folder + file.split('/').map(encodeURIComponent).join('/');
}

/** Returns the folder's address with a slash at the end, or throws. */
export function readFolderUrl(value: string): string {
  const fail = (reason: string): Error =>
    new Error(
      `The "sourceMappingUrl" option ${reason}. In config/heft.json, set it to the address of the folder ` +
        'that you publish the source maps to, such as "https://maps.example.com/my-solution/".'
    );
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw fail('is not a full address');
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') throw fail('must start with https:// or http://');
  // Do not repeat the value: it can hold a password or a token, and every
  // user of the solution could read it in the bundle.
  if (url.username || url.password) throw fail('must not have a user name or password, because everyone can read the bundles');
  if (/[?#]/.test(value)) throw fail('must not have a "?" or "#", because the name of each map is added to it');
  return url.href.endsWith('/') ? url.href : `${url.href}/`;
}
