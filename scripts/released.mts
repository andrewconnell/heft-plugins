import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// Prints the packages that release.yml publishes, as JSON for its matrix.
// It reads TAG, or release-please's outputs from OUTPUTS.

export interface Release {
  folder: string;
  name: string;
  version: string;
  tag: string;
}

export type ReleaseConfig = Record<string, { component: string }>;

/** The release that a tag such as `heft-stylelint-plugin-v0.1.0` names. */
export function releaseFromTag(tag: string, config: ReleaseConfig): Release {
  const [, component, version] = /^(.+)-v(\d+\.\d+\.\d+)$/.exec(tag) ?? [];
  const folder = Object.keys(config).find((path) => config[path]!.component === component);
  if (!component || !version || !folder) throw new Error(`${tag} is not the tag of a package in this repo`);
  return { folder, name: `@andrewconnell/${component}`, version, tag };
}

/** The releases that release-please made, from its action's outputs. */
export function releasesFromOutputs(outputs: Record<string, string>, config: ReleaseConfig): Release[] {
  const paths = JSON.parse(outputs.paths_released ?? '[]') as string[];
  return paths.map((path) => releaseFromTag(outputs[`${path}--tag_name`] ?? '', config));
}

export function readReleaseConfig(root: string): ReleaseConfig {
  return (JSON.parse(readFileSync(join(root, 'release-please-config.json'), 'utf8')) as { packages: ReleaseConfig }).packages;
}

if (import.meta.main) {
  const config = readReleaseConfig(join(import.meta.dirname, '..'));
  const { TAG, OUTPUTS } = process.env;
  const releases = TAG
    ? [releaseFromTag(TAG, config)]
    : releasesFromOutputs(JSON.parse(OUTPUTS || '{}') as Record<string, string>, config);
  console.log(JSON.stringify(releases));
}
