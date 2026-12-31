import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';

// Jest's resolver for SPFx projects. It finds the modules with localized
// strings, such as HelloWorldWebPartStrings, which exist only as names in
// config/config.json. Everything else goes to Jest.

interface ResolverOptions {
  /** Not set while Jest reads its config, when it also resolves the files that the config names. */
  rootDir?: string;
  defaultResolver: (request: string, options: ResolverOptions) => string;
}

const LOCALE = 'en-us';

const cache = new Map<string, { changed: number; strings: Record<string, string> }>();

/** Reads JSON that can have comments and trailing commas, as SPFx allows. */
export function parseJson(text: string): unknown {
  const string = '"(?:\\\\.|[^"\\\\])*"';
  const keep = (match: string, text?: string): string => text ?? '';
  return JSON.parse(
    text
      .replace(/^\uFEFF/, '')
      .replace(new RegExp(`(${string})|//.*|/\\*[\\s\\S]*?\\*/`, 'g'), keep)
      .replace(new RegExp(`(${string})|,(?=\\s*[}\\]])`, 'g'), keep)
  );
}

function localizedResources(rootDir: string): Record<string, string> {
  const path = join(rootDir, 'config/config.json');
  const changed = statSync(path, { throwIfNoEntry: false })?.mtimeMs;
  if (changed === undefined) return {};
  const known = cache.get(path);
  if (known?.changed === changed) return known.strings;

  let config: unknown;
  try {
    config = parseJson(readFileSync(path, 'utf8'));
  } catch (error) {
    throw new Error(`Could not read config/config.json: ${(error as Error).message}`);
  }
  const strings = (config as { localizedResources?: Record<string, string> } | null)?.localizedResources ?? {};
  cache.set(path, { changed, strings });
  return strings;
}

/** The file for US English, or the first one when there is none. */
function findStrings(rootDir: string, name: string, pattern: string): string {
  // Jest runs the CommonJS output, and watches only that folder
  const patterns = [pattern.replace(/^(\.\/)?lib\//, 'lib-commonjs/'), pattern];
  for (const candidate of patterns) {
    const exact = join(rootDir, candidate.replaceAll('{locale}', LOCALE));
    if (existsSync(exact)) return exact;
    const [before, after] = basename(candidate).split('{locale}');
    const folder = join(rootDir, dirname(candidate));
    if (after === undefined || !existsSync(folder)) continue;
    const files = readdirSync(folder).filter((file) => file.startsWith(before!) && file.endsWith(after)).sort();
    const file = files.find((item) => item.toLowerCase() === `${before}${LOCALE}${after}`.toLowerCase()) ?? files[0];
    if (file) return join(folder, file);
  }
  throw new Error(`No strings for "${name}". "localizedResources" in config/config.json points to ${pattern}, and there is no such file`);
}

/** Jest calls a resolver by this name. */
export function sync(request: string, options: ResolverOptions): string {
  const { rootDir } = options;
  const strings = rootDir ? localizedResources(rootDir) : {};
  if (rootDir && Object.hasOwn(strings, request)) return findStrings(rootDir, request, strings[request]!);

  // The same as the resolver of @rushstack/heft-jest-plugin, which this one
  // replaces: importing ./__mocks__/thing gives the module that Jest uses
  // for ./thing, and not a second copy.
  const mock = /^(\..*\/)__mocks__\/([^/]+)$/.exec(request);
  return options.defaultResolver(mock ? `${mock[1]}${mock[2]}` : request, options);
}
