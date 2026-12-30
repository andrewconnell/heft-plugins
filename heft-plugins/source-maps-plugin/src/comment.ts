// The last line of a bundle, which tells the browser where the map is. An
// address has no spaces or quotes. With one, it is code that writes such a
// comment, and minified code can have all of that in its last line.
const NAME: string = 'sourceMappingURL=';
const START: RegExp = /\s*\/[/*][#@]\s*$/;
const REST: RegExp = /^[^\s'"`]*(?:\s*\*\/)?\s*$/;

function split(text: string): { code: string; url?: string } {
  const at = text.lastIndexOf(NAME);
  // A bundle is large, so look only at what is around the name.
  const from = Math.max(0, at - 100);
  const start = at < 0 ? undefined : START.exec(text.slice(from, at));
  const rest = text.slice(at + NAME.length);
  if (!start || !REST.test(rest)) return { code: text };
  return { code: text.slice(0, from + start.index), url: rest.replace(/\s*(?:\*\/)?\s*$/, '') };
}

/** Where a bundle says that its map is. */
export function commentOf(text: string): string | undefined {
  return split(text).url;
}

/** Whether the map itself is in a bundle, in its comment or in a module. */
export function hasInlineMap(text: string): boolean {
  // Code that creates such a comment ends the text where the data starts.
  return /sourceMappingURL=data:[^\s'"`\\]{1,100},[\w+/%]{20}/.test(text);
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
