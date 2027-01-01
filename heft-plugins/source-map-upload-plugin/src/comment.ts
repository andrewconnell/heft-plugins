// What a bundle says about its source map. Every address counts only as a
// comment, because code and strings can have such text too.

const isCss = (file: string): boolean => file.endsWith('.css');

// Minified CSS has the comment on the line of the code. In a script, text in
// the middle of a line can be in a string, and webpack starts a line.
const CSS: RegExp = /\/\*[#@] ?sourceMappingURL=([^\s'"`*]+)/g;
const JS: RegExp = /(?:^|\n)[ \t]*(?:\/\/|\/\*)[#@] ?sourceMappingURL=([^\s'"`*]+)/g;

/** Where a bundle says that its map is, unless the map is in the bundle. */
export function addressOf(file: string, text: string): string | undefined {
  // Browsers use the last one.
  return [...text.matchAll(isCss(file) ? CSS : JS)].map(([, address]) => address).findLast((address) => !/^data:/i.test(address));
}

// The type can have quotes, as in charset="utf-8".
const DATA: RegExp = /sourceMappingURL=data:([^\s,]{0,100}),/gi;
const BASE64: RegExp = /[\w+/=-]*/y;
const LINE: RegExp = /[^\n]*/y;

/**
 * Whether the data at this place is a map. Code that makes a map has the same
 * start, and then no data.
 */
function isMap(text: string, start: number, type: string): boolean {
  const isBase64 = /;base64$/i.test(type);
  const pattern = isBase64 ? BASE64 : LINE;
  pattern.lastIndex = start;
  const data = pattern.exec(text)![0];
  const json = isBase64 ? Buffer.from(data, 'base64').toString() : data.replace(/%([0-7][\da-f])/gi, (_all, code: string) => String.fromCharCode(parseInt(code, 16)));
  // In a string, each quote has a "\" before it.
  return /^\s*\{\s*\\*"/.test(json) && /"(?:mappings|sections)\\*"/.test(json);
}

/**
 * Finds whole source maps in the text of a file. `comment` is one that webpack
 * or another tool put there for this file: a comment of its own, or the one in
 * each module of webpack's "eval" settings. `string` is any
 * other one, such as in a library that has a style sheet in its code.
 */
export function findMapInside(file: string, text: string): 'comment' | 'string' | undefined {
  let found: 'string' | undefined;
  for (const match of text.matchAll(DATA)) {
    const end = match.index + match[0].length;
    if (!isMap(text, end, match[1])) continue;
    const line = text.slice(text.lastIndexOf('\n', match.index) + 1, match.index);
    const before = isCss(file) ? /\/\*[#@] ?$/ : /^[ \t]*\/\/[#@] ?$/;
    if (before.test(line)) return 'comment';
    BASE64.lastIndex = end;
    BASE64.exec(text);
    if (text.startsWith('\\n//# sourceURL=webpack-internal:', BASE64.lastIndex)) return 'comment';
    found = 'string';
  }
  return found;
}
