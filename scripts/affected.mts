import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { publishedPackages, readJson } from './plugin-rules.mts';

// Finds what a change can break, so that a pull request tests only that.
//
//   node scripts/affected.mts <base commit>
//
// It prints one `name=JSON` line for each output of the "affected" job in
// pull-request.yml. Rush finds the packages whose files or dependencies
// changed. It reads the lockfile for each package, so a new dependency of
// one plugin does not test the others. This script adds the files that
// Rush does not know.

/** What every plugin is tested with. */
const SHARED =
  /^(test-projects\/_base\/|scripts\/(affected|test-project|pack|plugin-rules)\.mts$|common\/scripts\/|common\/config\/(?!rush\/(pnpm-lock|repo-state)\.)|\.github\/workflows\/pull-request\.yml$)/;
const TEMPLATE = /^(templates\/|scripts\/new-plugin\.mts$)/;
/** Files at the top of a package that do not change what it does. */
const DOCS = /^(heft-plugins|packages)\/[^/]+\/([^/]+\.md|LICENSE)$/;
/** With these, a package can be affected by a change outside its folder. */
const DEPENDENCIES = /^(common\/config\/rush\/pnpm-lock\.yaml$|packages\/)/;
/** The site, and the files that it makes pages from. See docs/site.md. */
const SITE =
  /^(site\/|heft-plugins\/[^/]+\/(README\.md|RUNBOOK\.md|package\.json|heft-plugin\.json|src\/schemas\/)|\.release-please-manifest\.json$|scripts\/(affected|plugin-rules)\.mts$|\.github\/workflows\/pull-request\.yml$)/;

export interface Change {
  /** Paths of the changed files. */
  changed: string[];
  /** Folders of the packages that Rush says are affected. */
  impacted: string[];
  /** Whether rush.json changed outside its list of projects. */
  rushSettings: boolean;
}

export interface Affected {
  /** Folders of the packages to build and test. */
  packages: string[];
  template: boolean;
  site: boolean;
}

export function findAffected({ changed, impacted, rushSettings }: Change, packages: string[]): Affected {
  const some = (pattern: RegExp): boolean => changed.some((file) => pattern.test(file));
  const shared = rushSettings || some(SHARED);
  // Rush counts every file in a folder, docs included
  const code = changed.filter((file) => !DOCS.test(file));
  const outside = code.some((file) => DEPENDENCIES.test(file));
  const tested = (folder: string): boolean =>
    (impacted.includes(folder) && (outside || code.some((file) => file.startsWith(`${folder}/`)))) ||
    changed.some((file) => file.startsWith(`test-projects/${basename(folder)}/`));
  return {
    packages: packages.filter((folder) => shared || tested(folder)),
    template: shared || some(TEMPLATE),
    site: some(SITE),
  };
}

/** What rush.json says apart from its list of projects. */
export function settings(rushJson: string): string {
  const json = JSON.parse(rushJson.replace(/^\s*\/\*[\s\S]*?\*\//gm, '').replace(/^\s*\/\/.*$/gm, '')) as Record<string, unknown>;
  return JSON.stringify({ ...json, projects: undefined });
}

/** Rush prints its own lines before the JSON. */
export function readRushOutput(output: string): string[] {
  const json = /^\{\n[\s\S]*^\}/m.exec(output)?.[0];
  if (!json) throw new Error(`Rush did not list the projects:\n${output}`);
  return (JSON.parse(json) as { projects: { path: string }[] }).projects.map(({ path }) => path);
}

function main(root: string, base: string): void {
  const run = (command: string, ...args: string[]): string => execFileSync(command, args, { cwd: root, encoding: 'utf8' });
  const start = run('git', 'merge-base', base, 'HEAD').trim();
  const affected = findAffected(
    {
      changed: run('git', 'diff', '-z', '--name-only', '--no-renames', start, 'HEAD').split('\0'),
      impacted: readRushOutput(run(process.execPath, 'common/scripts/install-run-rush.js', 'list', '--impacted-by', `git:${start}`, '--json')),
      rushSettings: settings(run('git', 'show', `${start}:rush.json`)) !== settings(readFileSync(join(root, 'rush.json'), 'utf8')),
    },
    publishedPackages(root)
  );
  const outputs = {
    folders: affected.packages,
    packages: affected.packages.map((folder) => readJson<{ name: string }>(join(root, folder, 'package.json')).name),
    plugins: affected.packages.filter((folder) => folder.startsWith('heft-plugins/')).map((folder) => basename(folder)),
    template: affected.template,
    site: affected.site,
  };
  for (const [name, value] of Object.entries(outputs)) console.log(`${name}=${JSON.stringify(value)}`);
}

if (import.meta.main) {
  const [base] = process.argv.slice(2);
  if (!base) throw new Error('Usage: node scripts/affected.mts <base commit>');
  main(join(import.meta.dirname, '..'), base);
}
