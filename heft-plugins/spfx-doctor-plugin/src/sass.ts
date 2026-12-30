import { readFile } from 'node:fs/promises';
import * as path from 'node:path';
import semver from 'semver';
import { list, type IFinding } from './findings.js';
import { findInstalled, RIG } from './packages.js';

export const SASS_FILES: string = 'src/**/*.scss';

// Before this version, Sass does not call @import deprecated.
const IMPORT_DEPRECATED: string = '1.80.0';

// A comment or a string, so that neither is searched. `//` in an address
// without quotes, as in url(https://…), does not start a comment.
const COMMENT_OR_STRING: RegExp = /\/\*[^]*?(?:\*\/|$)|(?<!:)\/\/.*|"(?:\\[^]|[^"\\\n])*"|'(?:\\[^]|[^'\\\n])*'/g;
const IMPORT: RegExp = /@import\s+([^;}]*)/g;

/** Whether one argument of `@import` stays an import in the CSS. */
function isPlainCss(argument: string): boolean {
  const [, address = ''] = /^(["'].*?["'])\s*$/.exec(argument) ?? [];
  // Anything else is url(…), or has a media query after it.
  return !address || /^.(?:https?:)?\/\//.test(address) || address.slice(0, -1).endsWith('.css');
}

/** The numbers of the lines where a file imports Sass with `@import`. */
export function findImports(scss: string): number[] {
  const blank = (text: string): string => text.replace(/[^\n]/g, ' ');
  const clean = scss.replace(COMMENT_OR_STRING, (text) => (text.startsWith('/') ? blank(text) : text));
  // Strings without the characters that end a statement.
  const safe = clean.replace(COMMENT_OR_STRING, (text) => text.replace(/[;},]/g, '_').replaceAll('@import', '_import'));
  return [...safe.matchAll(IMPORT)]
    .filter(([, value]) => value!.split(',').some((argument) => !isPlainCss(argument.trim())))
    .map(({ index }) => safe.slice(0, index).split('\n').length);
}

/** The version of Sass that builds the project. */
function sassVersion(root: string): string | undefined {
  return ['@rushstack/heft-sass-plugin', 'sass-embedded'].reduce(
    (found, name) => found && findInstalled(found.folder, name),
    findInstalled(root, RIG)
  )?.version;
}

export async function checkSass(root: string, files: string[]): Promise<IFinding[]> {
  const version = sassVersion(root);
  if (!version || !semver.valid(version) || semver.lt(version, IMPORT_DEPRECATED)) return [];
  const places: string[] = [];
  for (const file of [...files].sort()) {
    const name = path.relative(root, file).replaceAll('\\', '/');
    places.push(...findImports(await readFile(file, 'utf-8')).map((line) => `${name}:${line}`));
  }
  if (places.length === 0) return [];
  return [
    {
      id: 'sass-import',
      problem: `Sass has deprecated @import and will remove it, and SPFx hides the warning: ${list(places)}`,
      fix: 'Load the files with @use or @forward. See https://sass-lang.com/documentation/breaking-changes/import/'
    }
  ];
}
