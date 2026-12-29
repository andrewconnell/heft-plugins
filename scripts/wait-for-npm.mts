import { waitUntil } from './first-publish.mts';
import type { Release } from './released.mts';

// Waits until npm shows each released version as `latest`. npm can take
// some minutes after a publish, and the site shows what npm shows.
//
//   PACKAGES='[{"name":"…","version":"…"}]' node scripts/wait-for-npm.mts
//
// release.yml runs it before it updates the site.

const WAIT = 15 * 60 * 1000;

/** Whether `latest` is the released version, or a newer release. */
function isShown(latest: string, version: string): boolean {
  return !latest.includes('-') && latest.localeCompare(version, 'en', { numeric: true }) >= 0;
}

/** Returns one line for each package that npm does not show in time. */
export async function waitForNpm(
  releases: Pick<Release, 'name' | 'version'>[],
  latest: (name: string) => Promise<string>,
  timeout: number,
  interval: number
): Promise<string[]> {
  const missing = await Promise.all(
    releases.map(async ({ name, version }) => {
      let last = '';
      const check = async (): Promise<boolean> => {
        try {
          const found = await latest(name);
          last = `latest is ${found}`;
          return isShown(found, version);
        } catch (error) {
          last = (error as Error).message;
          return false;
        }
      };
      return (await waitUntil(check, timeout, interval)) ? [] : [`${name}@${version}: ${last}`];
    })
  );
  return missing.flat();
}

/** Asks the address that the site build asks: site/src/content/npm.ts. */
async function latestOnNpm(name: string): Promise<string> {
  const response = await fetch(`https://registry.npmjs.org/${name}/latest`, { signal: AbortSignal.timeout(10_000) });
  if (!response.ok) throw new Error(`npm answered ${response.status}`);
  const { version } = (await response.json()) as { version?: unknown };
  if (typeof version !== 'string') throw new Error('npm answered without a version');
  return version;
}

if (import.meta.main) {
  const releases = JSON.parse(process.env.PACKAGES || '[]') as Release[];
  if (releases.length === 0) throw new Error('PACKAGES names no package');
  const missing = await waitForNpm(releases, latestOnNpm, WAIT, 10_000);
  for (const line of missing) console.log(`::error::npm does not show ${line}`);
  if (missing.length > 0) process.exitCode = 1;
  else console.log('npm shows every released version');
}
