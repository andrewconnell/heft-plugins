// The last line of a bundle, which tells the browser where the map is. Code,
// strings and other comments can have such text too, so this accepts only what
// webpack writes: a comment on a line of its own. An address has no spaces or
// quotes, and no end of a block comment, which would mean that the line is
// inside one.
const JS: string = String.raw`(?:^|\n)\/\/[#@] ?sourceMappingURL=((?:(?!\*\/)[^\s'"\x60])*)`;
const CSS: string = String.raw`(?:^|\n)\/\*[#@] ?sourceMappingURL=([^\s*'"\x60]*)[ \t]*\*\/`;
// Comments that another plugin added below it, such as a license.
const COMMENTS: string = String.raw`(?:\s*(?:\/\*[^*]*(?:\*(?!\/)[^*]*)*\*\/|\/\/[^\n]*(?![^\n])))*`;

const isCss = (file: string): boolean => file.endsWith('.css');
const find = (file: string, text: string, after: string = ''): RegExpExecArray | null =>
  new RegExp(`${isCss(file) ? CSS : JS}${after}\\s*$`).exec(text);

/** Where a bundle says that its map is. */
export function commentOf(file: string, text: string): string | undefined {
  return (find(file, text) ?? find(file, text, COMMENTS))?.[1];
}

// A map in a comment. Code that creates one ends the text before the data.
const DATA: RegExp = /sourceMappingURL=data:[^\s'"`\\]{1,100},[\w+/=]{20}/;
// What webpack's "eval" settings put in the text of each module.
const EVAL: RegExp = /sourceMappingURL=data:[^\s'"`\\]{1,100},[\w+/=]{20,}\\n\/\/# sourceURL=webpack-internal:/;

/** Whether a `devtool` setting puts the maps in the bundles. */
export function putsMapsInBundles(devtool: unknown): boolean {
  return typeof devtool === 'string' && /inline|eval-./.test(devtool);
}

/**
 * Whether webpack put the map in the bundle. The text of a library can have a
 * map of its own, which says nothing about this project. With a `devtool` that
 * puts maps in the bundles, every map counts, wherever another plugin moved it.
 */
export function hasOwnMap(file: string, text: string, devtool?: unknown): boolean {
  if (putsMapsInBundles(devtool) && DATA.test(text)) return true;
  return commentOf(file, text)?.startsWith('data:') || EVAL.test(text);
}

/** Makes a bundle point to `url`, in place of what it points to now. */
export function setComment(file: string, text: string, url: string): string {
  // Cut only at the very end of the file, where no code can follow.
  const code = text.slice(0, find(file, text)?.index);
  const comment = `# sourceMappingURL=${url}`;
  return `${code}\n${isCss(file) ? `/*${comment} */` : `//${comment}`}`;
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
