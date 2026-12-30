import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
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
const LOCKFILE = 'common/config/rush/pnpm-lock.yaml';
/**
 * The site, the files that it makes pages from, and the scripts that it
 * imports, also through other scripts. See docs/site.md.
 */
const SITE =
  /^(site\/|(heft-plugins|packages)\/[^/]+\/(README\.md|RUNBOOK\.md|package\.json|heft-plugin\.json|src\/schemas\/)|\.release-please-manifest\.json$|scripts\/(affected|test-project|pack|plugin-rules)\.mts$|\.github\/workflows\/pull-request\.yml$)/;

export interface Change {
  /** Paths of the changed files. */
  changed: string[];
  /** Folders of the packages that Rush says are affected. */
  impacted: string[];
  /** Whether the settings in rush.json or the lockfile changed. */
  settings: boolean;
}

export interface Affected {
  /** Folders of the packages to build and test. */
  packages: string[];
  template: boolean;
  site: boolean;
}

export function findAffected({ changed, impacted, settings }: Change, packages: string[]): Affected {
  const some = (pattern: RegExp): boolean => changed.some((file) => pattern.test(file));
  const shared = settings || some(SHARED);
  const tested = (folder: string): boolean =>
    impacted.includes(folder) || changed.some((file) => file.startsWith(`test-projects/${basename(folder)}/`));
  // a new plugin gets what every plugin has
  const common = changed.includes(LOCKFILE) && packages.every((folder) => impacted.includes(folder));
  return {
    packages: packages.filter((folder) => shared || tested(folder)),
    template: shared || common || some(TEMPLATE),
    site: some(SITE),
  };
}

/** What rush.json says apart from its list of projects. */
export function rushSettings(rushJson: string): string {
  const json = JSON.parse(rushJson.replace(/^\s*\/\*[\s\S]*?\*\//gm, '').replace(/^\s*\/\/.*$/gm, '')) as Record<string, unknown>;
  return JSON.stringify({ ...json, projects: undefined });
}

/** What the lockfile says before it lists packages. Rush does not compare it. */
export function lockfileSettings(lockfile: string): string {
  const end = lockfile.indexOf('\nimporters:\n');
  if (end < 0) throw new Error(`${LOCKFILE} has no "importers:"`);
  return lockfile.slice(0, end);
}

/**
 * Rush counts every file in a folder, docs included. This calls `use` with
 * a temporary checkout of HEAD in which the docs are as they were at
 * `start`, and leaves the files in `root` alone.
 */
export function withoutDocs<T>(root: string, start: string, changed: string[], use: (copy: string) => T): T {
  const parent = mkdtempSync(join(tmpdir(), 'affected-'));
  const copy = join(parent, 'copy');
  const git = (cwd: string, ...args: string[]): string => execFileSync('git', args, { cwd, encoding: 'utf8' });
  try {
    git(root, 'worktree', 'add', '--quiet', '--detach', copy, 'HEAD');
    for (const file of changed.filter((path) => DOCS.test(path))) {
      if (git(copy, 'ls-tree', '--name-only', start, '--', file)) git(copy, 'checkout', '--quiet', start, '--', file);
      else git(copy, 'rm', '--quiet', '--', file);
    }
    return use(copy);
  } finally {
    // not `prune`, which also forgets other worktrees that are not there now
    if (existsSync(copy)) git(root, 'worktree', 'remove', '--force', copy);
    rmSync(parent, { recursive: true, force: true });
  }
}

/** Rush prints its own lines before the JSON. */
export function readRushOutput(output: string): string[] {
  const json = /^\{\n[\s\S]*^\}/m.exec(output)?.[0];
  if (!json) throw new Error(`Rush did not list the projects:\n${output}`);
  return (JSON.parse(json) as { projects: { path: string }[] }).projects.map(({ path }) => path);
}

function main(root: string, base: string): void {
  const run = (command: string, args: string[], cwd = root): string => execFileSync(command, args, { cwd, encoding: 'utf8' });
  const start = run('git', ['merge-base', base, 'HEAD']).trim();
  const changed = run('git', ['diff', '-z', '--name-only', '--no-renames', start, 'HEAD']).split('\0');
  const differs = (file: string, read: (text: string) => string): boolean =>
    changed.includes(file) && read(run('git', ['show', `${start}:${file}`])) !== read(run('git', ['show', `HEAD:${file}`]));
  const affected = findAffected(
    {
      changed,
      impacted: withoutDocs(root, start, changed, (copy) =>
        readRushOutput(run(process.execPath, ['common/scripts/install-run-rush.js', 'list', '--impacted-by', `git:${start}`, '--json'], copy))
      ),
      settings: differs('rush.json', rushSettings) || differs(LOCKFILE, lockfileSettings),
    },
    publishedPackages(root)
  );
  const packageName = (folder: string): string => readJson<{ name: string }>(join(root, folder, 'package.json')).name;
  const outputs = {
    folders: affected.packages,
    packages: affected.packages.map(packageName),
    // one test project each
    projects: affected.packages.map((folder) => ({ name: basename(folder), package: packageName(folder) })),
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
