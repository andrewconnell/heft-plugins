import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pageSlug, pluginPage } from './plugin-rules.mts';

// The setup command (packages/heft-plugins) adds a plugin to a project's
// config/heft.json. What it adds comes from each plugin's README, so that
// the command and the docs cannot say different things. See ADR 0030.
// This writes that list to the command's package, and a test compares the
// two on every pull request. After a change to a "Configure" section, or
// with a new plugin, run:
//
//   node scripts/setup-catalog.mts

export const CATALOG_FILE = 'packages/heft-plugins/src/catalog.json';

const SCOPE = '@andrewconnell/';

export interface CatalogEntry {
  /** The plugin's npm package. */
  package: string;
  /** The plugin's page, with its options. */
  homepage: string;
  /** The README's config/heft.json, without the example options. */
  heftJson: Record<string, unknown>;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Drops every `options` next to a `pluginPackage`. A README shows example
 * values there, such as a made-up address, and a plugin with no options
 * never breaks a build (PLUGIN.md).
 */
function withoutOptions(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(withoutOptions);
  if (!isObject(value)) return value;
  const entries = Object.entries(value).filter(([key]) => !(key === 'options' && typeof value.pluginPackage === 'string'));
  return Object.fromEntries(entries.map(([key, item]) => [key, withoutOptions(item)]));
}

/** Every `pluginPackage` in a config. */
export function pluginPackages(value: unknown): string[] {
  if (Array.isArray(value)) return value.flatMap(pluginPackages);
  if (!isObject(value)) return [];
  return Object.entries(value).flatMap(([key, item]) =>
    key === 'pluginPackage' && typeof item === 'string' ? [item] : pluginPackages(item)
  );
}

/** The config/heft.json that a README's "Configure" section shows first. */
export function readSnippet(readme: string, packageName: string): Record<string, unknown> {
  const section = /^## Configure\n([\s\S]*?)(?=^## |(?![\s\S]))/m.exec(readme)?.[1];
  if (section === undefined) throw new Error('README.md has no "Configure" section');
  const block = /^```json\n([\s\S]*?)^```/m.exec(section)?.[1];
  if (block === undefined) throw new Error('the "Configure" section of README.md has no JSON block');
  let json: unknown;
  try {
    json = JSON.parse(block);
  } catch (error) {
    throw new Error(`the first JSON block under "Configure" in README.md is not valid JSON: ${(error as Error).message}`);
  }
  if (!isObject(json)) throw new Error('the first JSON block under "Configure" in README.md must be an object');
  const packages = pluginPackages(json);
  if (!packages.includes(packageName)) {
    throw new Error(`the first JSON block under "Configure" in README.md must load ${packageName}`);
  }
  // The command installs what the config loads, and only from this repo.
  const foreign = packages.filter((name) => !name.startsWith(SCOPE));
  if (foreign.length > 0) {
    throw new Error(`the first JSON block under "Configure" in README.md loads ${foreign.join(', ')}, which the setup command cannot install`);
  }
  return withoutOptions(json) as Record<string, unknown>;
}

/** Every Heft plugin in the repo, by the name that `add` takes. */
export function buildCatalog(root: string): Record<string, CatalogEntry> {
  const parent = join(root, 'heft-plugins');
  const folders = readdirSync(parent)
    .sort()
    .map((name) => `heft-plugins/${name}`)
    .filter((folder) => existsSync(join(root, folder, 'package.json')));
  return Object.fromEntries(
    folders.map((folder) => {
      const { name } = JSON.parse(readFileSync(join(root, folder, 'package.json'), 'utf8')) as { name: string };
      const slug = pageSlug(folder);
      try {
        const heftJson = readSnippet(readFileSync(join(root, folder, 'README.md'), 'utf8'), name);
        return [slug, { package: name, homepage: pluginPage(slug), heftJson }];
      } catch (error) {
        throw new Error(`${folder}: ${(error as Error).message}`);
      }
    })
  );
}

export function catalogText(root: string): string {
  return `${JSON.stringify(buildCatalog(root), null, 2)}\n`;
}

/** Returns a message when the file in the package is not what the READMEs say. */
export function checkCatalog(root: string): string[] {
  const path = join(root, CATALOG_FILE);
  if (existsSync(path) && readFileSync(path, 'utf8') === catalogText(root)) return [];
  return [`${CATALOG_FILE} is not what the plugins' READMEs say. Run "node scripts/setup-catalog.mts"`];
}

if (import.meta.main) {
  const root = join(import.meta.dirname, '..');
  writeFileSync(join(root, CATALOG_FILE), catalogText(root));
  console.log(`Wrote ${CATALOG_FILE}`);
}
