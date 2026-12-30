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

// SPFx puts a hash of 32 characters in the names of localized files, and
// does not tell webpack about it. Webpack's own hashes have 20.
const LONG_HASH: RegExp = /[._-][0-9a-f]{20,64}(?=\.[a-z]+$)/;

/**
 * The name that a bundle has in every build: its file name without the hash,
 * and without `.js`.
 */
export function bundleName({ name, info }: Pick<IAsset, 'name' | 'info'>): string {
  let stable = name;
  for (const hash of HASHES.flatMap((key) => info[key] ?? [])) {
    if (typeof hash !== 'string' || hash === '') continue;
    const at = stable.lastIndexOf(hash);
    if (at < 0) continue;
    // The character before the hash separates it, unless a folder starts there.
    const start = /[._-]/.test(stable[at - 1] ?? '') ? at - 1 : at;
    stable = stable.slice(0, start) + stable.slice(at + hash.length);
  }
  return stable.replace(LONG_HASH, '').replace(/\.js$/, '');
}

/** The bundles in webpack's result, without images, source maps and other files. */
export function readSizes(assets: Iterable<IAsset>): Sizes {
  const sizes: Sizes = new Map();
  for (const asset of assets) {
    // SPFx adds a copy of every file in release/assets, outside the output folder.
    if (/^\.\.[\\/]/.test(asset.name) || !BUNDLE.test(asset.name)) continue;
    const name = bundleName(asset);
    sizes.set(name, (sizes.get(name) ?? 0) + asset.source.size());
  }
  return sizes;
}
