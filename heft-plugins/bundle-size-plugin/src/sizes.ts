/** The size of each bundle in bytes, by its name without a hash. */
export type Sizes = Map<string, number>;

/** What the plugin uses of a file in webpack's result. */
export interface IAsset {
  name: string;
  source: { size(): number };
  info: Record<string, unknown>;
}

const BUNDLE: RegExp = /\.(js|mjs|css)$/;

// Where webpack keeps the hashes that it put in a file's name.
const HASHES: string[] = ['contenthash', 'chunkhash', 'modulehash', 'fullhash'];

// In production, SPFx ends the name of a localized file with an MD5 hash, and
// does not tell webpack about it.
const LOCALIZED_HASH: RegExp = /_[0-9a-f]{32}(?=\.js$)/;

/**
 * The name that a bundle has in every build: its file name without the hash,
 * and without `.js`.
 */
export function bundleName({ name, info }: Pick<IAsset, 'name' | 'info'>, production: boolean): string {
  let stable = name;
  const hashes = HASHES.flatMap((key) => info[key] ?? []);
  for (const hash of hashes) {
    if (typeof hash !== 'string' || hash === '') continue;
    const at = stable.lastIndexOf(hash);
    if (at < 0) continue;
    // The character before the hash separates it, unless a folder starts there.
    const start = /[._-]/.test(stable[at - 1] ?? '') ? at - 1 : at;
    stable = stable.slice(0, start) + stable.slice(at + hash.length);
  }
  // With a hash from webpack, what is left is the bundle's own name, also when
  // a part of it looks like a hash.
  if (production && hashes.length === 0) stable = stable.replace(LOCALIZED_HASH, '');
  return stable.replace(/\.js$/, '');
}

/**
 * The bundles in webpack's result, without images, source maps and other files.
 * `shared` has the files of each name that more than one file has.
 */
export function readSizes(assets: Iterable<IAsset>, production: boolean): { sizes: Sizes; shared: Map<string, string[]> } {
  const sizes: Sizes = new Map();
  const files = new Map<string, string[]>();
  for (const asset of assets) {
    // SPFx adds a copy of every file in release/assets, outside the output folder.
    if (/^\.\.[\\/]/.test(asset.name) || !BUNDLE.test(asset.name)) continue;
    const name = bundleName(asset, production);
    sizes.set(name, (sizes.get(name) ?? 0) + asset.source.size());
    files.set(name, [...(files.get(name) ?? []), asset.name]);
  }
  return { sizes, shared: new Map([...files].filter(([, names]) => names.length > 1)) };
}
