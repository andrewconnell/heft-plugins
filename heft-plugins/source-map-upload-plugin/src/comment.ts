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

/** A source map that is an object in the code, with everything in it. */
export interface IMapObject {
  sources: unknown[];
  sourcesContent: unknown[];
  mappings: string;
}

const START: RegExp = /\{\s*(\\*)(["'`]?)(?:version|file|sourceRoot|sources|sourcesContent|names|mappings|ignoreList|x_google_ignoreList|debugId)\1\2\s*:/g;
const KEY: RegExp = /[\w$]+/y;
const PLAIN: RegExp = /-?[\d.]+(?:e[+-]?\d+)?|null|true|false|!0|!1|void 0/y;
const SPACE: RegExp = /\s*/y;
const ESCAPES: Record<string, string> = { n: '\n', r: '\r', t: '\t', b: '\b', f: '\f', v: '\v', 0: '\0', '\n': '', '\r\n': '' };

const decode = (text: string): string =>
  text.replace(/\\(?:x([\da-f]{2})|u([\da-f]{4})|u\{([\da-f]{1,6})\}|(\r\n|[\s\S]))/gi, (_all, x?: string, u?: string, long?: string, one: string = '') => {
    const code = x ?? u ?? long;
    return code === undefined ? (ESCAPES[one] ?? one) : String.fromCodePoint(Math.min(parseInt(code, 16), 0x10ffff));
  });

/** Where a string ends that has `quote` around it, or -1. `from` is inside it. */
function endOfString(text: string, from: number, quote: string): number {
  for (let index = from; index < text.length; index++) {
    if (text[index] === '\\') index++;
    else if (text[index] === quote) return index;
    else if (quote === '`' && text.startsWith('${', index)) return -1;
  }
  return -1;
}

/** Reads code that has only fixed values. Anything else, such as a variable, throws. */
class Literal {
  public constructor(
    private readonly _text: string,
    private _index: number
  ) {}

  public read(): unknown {
    const first = this._next();
    if (/["'`]/.test(first)) return this._string(first);
    if (first === '[') return this._list(']', () => this.read());
    if (first === '{') {
      return Object.fromEntries(
        this._list('}', () => {
          const quote = this._next();
          const key = /["']/.test(quote) ? this._string(quote) : this._match(KEY);
          if (this._next() !== ':') throw new Error('not a literal');
          this._index++;
          return [key, this.read()] as const;
        })
      );
    }
    return this._match(PLAIN);
  }

  private _next(): string {
    SPACE.lastIndex = this._index;
    this._index += SPACE.exec(this._text)![0].length;
    return this._text[this._index] ?? '';
  }

  private _match(pattern: RegExp): string {
    pattern.lastIndex = this._index;
    const found = pattern.exec(this._text)?.[0];
    if (!found) throw new Error('not a literal');
    this._index += found.length;
    return found;
  }

  private _string(quote: string): string {
    const end = endOfString(this._text, this._index + 1, quote);
    if (end < 0) throw new Error('not a literal');
    const text = this._text.slice(this._index + 1, end);
    this._index = end + 1;
    return decode(text);
  }

  private _list<T>(close: string, read: () => T): T[] {
    const items: T[] = [];
    this._index++;
    while (this._next() !== close) {
      items.push(read());
      if (this._next() === ',') this._index++;
      else if (this._next() !== close) throw new Error('not a literal');
    }
    this._index++;
    return items;
  }
}

function readMap(text: string, index: number, backslashes: string, quote: string): IMapObject | undefined {
  // JSON in a string: `JSON.parse('{"version":3}')`, or code in "eval".
  const before = text[index - 1] ?? '';
  const outer = backslashes.length % 2 === 1 ? quote : /["'`]/.test(before) ? before : '';
  if (outer) {
    const end = endOfString(text, index, outer);
    const [found] = end < 0 ? [] : findMapObjects(decode(text.slice(index, end)), true);
    if (found) return found;
  }
  if (backslashes) return undefined;
  let value: unknown;
  try {
    value = new Literal(text, index).read();
  } catch {
    return undefined;
  }
  const { sources, sourcesContent, mappings } = value as Partial<Record<keyof IMapObject, unknown>>;
  if (typeof mappings !== 'string' || !Array.isArray(sourcesContent) || !sourcesContent.some((one) => typeof one === 'string' && one.trim() && one !== 'null')) return undefined;
  return { sources: Array.isArray(sources) ? sources : [], sourcesContent, mappings };
}

/**
 * Finds source maps that are objects in the code, such as those that
 * css-loader writes, or JSON in a string. Code that handles maps has variables
 * in such an object, so it does not count.
 */
export function findMapObjects(text: string, onlyAtStart: boolean = false): IMapObject[] {
  const found: IMapObject[] = [];
  for (const match of text.matchAll(START)) {
    if (onlyAtStart && match.index > 0) break;
    const map = readMap(text, match.index, match[1], match[2]);
    if (map) found.push(map);
  }
  return found;
}
