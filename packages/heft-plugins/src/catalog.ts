import { readFileSync } from 'node:fs';

// catalog.json is generated from the plugins' READMEs. Never edit it by
// hand: run `node scripts/setup-catalog.mts` from the repo root.

export interface CatalogEntry {
  /** The plugin's npm package. */
  package: string;
  /** The plugin's page, with its options. */
  homepage: string;
  /** The config/heft.json of the plugin's README, without its example options. */
  heftJson: Record<string, unknown>;
}

/** The plugins, by short name such as `stylelint`. */
export type Catalog = Record<string, CatalogEntry>;

export interface CatalogPlugin extends CatalogEntry {
  /** The short name. */
  name: string;
}

export function readCatalog(): Catalog {
  return JSON.parse(readFileSync(new URL('./catalog.json', import.meta.url), 'utf8')) as Catalog;
}

/**
 * Finds a plugin by its short name (`stylelint`), its folder name
 * (`stylelint-plugin`) or its package, with or without the scope.
 */
export function findPlugin(catalog: Catalog, name: string): CatalogPlugin | undefined {
  const short = name.replace(/^@andrewconnell\//, '').replace(/^heft-/, '');
  for (const candidate of [name, short, short.replace(/-plugin$/, '')]) {
    const entry = Object.hasOwn(catalog, candidate) ? catalog[candidate] : undefined;
    if (entry) return { name: candidate, ...entry };
  }
  return undefined;
}
