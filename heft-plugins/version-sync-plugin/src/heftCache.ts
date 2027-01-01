import { createRequire } from 'node:module';
import type { HeftConfiguration } from '@rushstack/heft';

/** The part of `@rushstack/node-core-library` that this plugin uses. */
interface INodeCoreLibrary {
  PackageJsonLookup: { instance: { clearCache(): void } };
}

/**
 * Makes Heft and SPFx read `package.json` again. They share one cache, which
 * Heft fills before any task runs. SPFx takes the version of components with
 * `"version": "*"` from it. Throws when Heft then does not have `version`.
 */
export function reloadPackageJson(heftConfiguration: HeftConfiguration, version: string): void {
  // The cache is in Heft's own copy of the library. A dependency of this
  // plugin could be another copy, with a cache that nobody uses.
  const heft = createRequire(import.meta.url).resolve('@rushstack/heft');
  const library = createRequire(heft)('@rushstack/node-core-library') as INodeCoreLibrary;
  library.PackageJsonLookup.instance.clearCache();
  const { version: actual } = heftConfiguration.projectPackageJson;
  if (actual !== version) throw new Error(`Heft has ${actual}`);
}
