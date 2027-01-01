import type { Compilation, Module } from 'webpack';

// Finds source maps that are in the code of a bundle as objects. The source
// maps plugin and the source map upload plugin have the same copy of this
// file: see ADR 0026.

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

/**
 * Where a string ends that has `quote` around it. `from` is inside it. It is
 * not a string, or not a fixed one, when `isClosed` is false.
 */
function findEnd(text: string, from: number, quote: string): { end: number; isClosed: boolean } {
  for (let index = from; index < text.length; index++) {
    const one = text[index];
    if (one === '\\') index++;
    else if (one === quote) return { end: index, isClosed: true };
    else if (quote === '`' ? text.startsWith('${', index) : one === '\n') return { end: index, isClosed: false };
  }
  return { end: text.length, isClosed: false };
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
    const { end, isClosed } = findEnd(this._text, this._index + 1, quote);
    if (!isClosed) throw new Error('not a literal');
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

function readMap(text: string, index: number): IMapObject | undefined {
  let value: unknown;
  try {
    value = new Literal(text, index).read();
  } catch {
    return undefined;
  }
  const { sources, sourcesContent, mappings } = value as Partial<Record<keyof IMapObject, unknown>>;
  if (typeof mappings !== 'string' || !Array.isArray(sourcesContent)) return undefined;
  if (!sourcesContent.some((one) => typeof one === 'string' && one.trim() && one !== 'null')) return undefined;
  return { sources: Array.isArray(sources) ? sources : [], sourcesContent, mappings };
}

/**
 * Finds source maps that are objects in the code, such as those that
 * css-loader writes, or JSON in a string. Code that handles maps has variables
 * in such an object, so it does not count.
 */
export function findMapObjects(text: string): IMapObject[] {
  const found: IMapObject[] = [];
  // How far the strings with each quote are read. A string can have very many
  // objects, and each one would read the rest of it again.
  const read: Record<string, number> = {};
  let done = 0;
  for (const { index, 1: backslashes, 2: quote } of text.matchAll(START)) {
    if (index < done) continue;
    // JSON in a string: `JSON.parse('{"version":3}')`, or code in "eval".
    const before = text[index - 1] ?? '';
    const outer = /["'`]/.test(before) ? before : backslashes!.length % 2 === 1 ? quote! : '';
    if (outer && index >= (read[outer] ?? 0)) {
      const { end, isClosed } = findEnd(text, index, outer);
      read[outer] = end;
      const inner = isClosed ? findMapObjects(decode(text.slice(index, end))) : [];
      found.push(...inner);
      if (inner.length > 0) {
        done = end;
        continue;
      }
    }
    const map = backslashes ? undefined : readMap(text, index);
    if (map) found.push(map);
  }
  return found;
}

const LIBRARY: RegExp = /(?:^|[\\/])node_modules[\\/]/;

function modulesOf({ modules, children }: Compilation): Module[] {
  // Webpack can join modules into one, which then has them in a list.
  const all = [...modules].flatMap((module) => [module, ...((module as { modules?: Module[] }).modules ?? [])]);
  return [...all, ...children.flatMap(modulesOf)];
}

/** Finds out whether a map has only code of libraries. */
export function createIsFromLibrary(compilations: Compilation[]): (map: IMapObject) => boolean {
  const keyOf = ({ sources, sourcesContent, mappings }: IMapObject): string => JSON.stringify([sources, sourcesContent, mappings]);
  let known: Set<string> | undefined;
  return (map) => {
    if (map.sources.length > 0 && map.sources.every((source) => LIBRARY.test(String(source)))) return true;
    // A library can come with such a map, and its paths then look like those
    // of a project. Webpack knows which module it came in.
    known ??= new Set(
      compilations
        .flatMap(modulesOf)
        .filter((module) => LIBRARY.test((module as { resource?: string }).resource ?? ''))
        .flatMap((module) => findMapObjects(module.originalSource()?.source().toString() ?? ''))
        .map(keyOf)
    );
    return known.has(keyOf(map));
  };
}
