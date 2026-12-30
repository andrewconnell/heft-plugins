import { existsSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { CATEGORIES, publishedPackages, readJson } from './plugin-rules.mts';

// Checks that the README.md of the repo lists every released plugin.
// root-readme.test.mts runs it on every pull request.

const SITE = 'https://heftplugins.andrewconnell.com';

/** The table rows below a `### ` heading, up to the next heading. */
function tableRows(markdown: string, heading: string): string[] {
  const lines = markdown.split('\n');
  const start = lines.indexOf(`### ${heading}`);
  if (start < 0) return [];
  const after = lines.slice(start + 1);
  const end = after.findIndex((line) => /^#{1,3} /.test(line));
  return after.slice(0, end < 0 ? undefined : end).filter((line) => line.startsWith('|'));
}

/**
 * Returns one message for each released plugin without a complete row. A
 * plugin that is not released may have a row, because its row has to be on
 * `main` before its release pull request can pass.
 */
export function checkRootReadme(root: string): string[] {
  const path = join(root, 'README.md');
  if (!existsSync(path)) return ['README.md is missing'];
  const readme = readFileSync(path, 'utf8');
  const versions = readJson<Record<string, string>>(join(root, '.release-please-manifest.json'));
  return publishedPackages(root)
    .filter((folder) => folder.startsWith('heft-plugins/') && (versions[folder] ?? '0.0.0') !== '0.0.0')
    .flatMap((folder) => {
      const { name, category } = readJson<{ name: string; category: keyof typeof CATEGORIES }>(join(root, folder, 'package.json'));
      const page = `${SITE}/plugins/${basename(folder).replace(/-plugin$/, '')}/`;
      const links = [page, `${page}llms.txt`, `https://www.npmjs.com/package/${name}`];
      const heading = CATEGORIES[category];
      const missing = tableRows(readme, heading)
        .map((row) => links.filter((link) => !row.includes(`](${link})`)))
        .reduce((best, links) => (links.length < best.length ? links : best), links);
      return missing.length === 0 ? [] : [`README.md: the row of ${name} under "### ${heading}" must link to ${missing.join(', ')}`];
    });
}
