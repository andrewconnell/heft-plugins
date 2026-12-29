import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { packPackage } from './pack.mts';

// Publishes the first version of each released package that npm does not
// have yet. npm accepts a trusted publisher only for a package that
// exists, so a person runs this once for each new package.
//
//   node scripts/first-publish.mts          lists what it would publish
//   node scripts/first-publish.mts --yes    publishes
//
// Steps: docs/releasing.md

interface PackageJson {
  name: string;
  version: string;
}

/** Released folders, which are the ones past release-please's 0.0.0. */
export function releasedFolders(manifest: Record<string, string>): string[] {
  return Object.keys(manifest).filter((folder) => manifest[folder] !== '0.0.0');
}

async function isOnNpm(name: string): Promise<boolean> {
  const response = await fetch(`https://registry.npmjs.org/${name.replace('/', '%2f')}`);
  if (response.status !== 200 && response.status !== 404) {
    throw new Error(`npm answered ${response.status} for ${name}`);
  }
  return response.status === 200;
}

function git(root: string, ...args: string[]): { ok: boolean; output: string } {
  const result = spawnSync('git', args, { cwd: root, encoding: 'utf8' });
  return { ok: result.status === 0, output: result.stdout.trim() };
}

async function main(): Promise<void> {
  const root = join(import.meta.dirname, '..');
  const publish = process.argv.includes('--yes');
  const manifest = JSON.parse(readFileSync(join(root, '.release-please-manifest.json'), 'utf8')) as Record<string, string>;

  const pending: { folder: string; pkg: PackageJson }[] = [];
  for (const folder of releasedFolders(manifest)) {
    const pkg = JSON.parse(readFileSync(join(root, folder, 'package.json'), 'utf8')) as PackageJson;
    if (!(await isOnNpm(pkg.name))) pending.push({ folder, pkg });
  }
  if (pending.length === 0) {
    console.log('Every released package is on npm.');
    return;
  }

  // Publish exactly what was released.
  for (const { folder, pkg } of pending) {
    const tag = `${pkg.name.split('/')[1]}-v${pkg.version}`;
    const same = git(root, 'diff', '--quiet', tag, '--', folder);
    const clean = git(root, 'status', '--porcelain', '--', folder);
    if (!same.ok || clean.output !== '') {
      throw new Error(`${folder} is not the same as the tag ${tag}. Run "git fetch --tags" and "git checkout ${tag}" first.`);
    }
  }

  const out = mkdtempSync(join(tmpdir(), 'first-publish-'));
  for (const { folder, pkg } of pending) {
    const tarball = packPackage(root, folder, out);
    console.log(`${pkg.name}@${pkg.version}: ${tarball}`);
    if (!publish) continue;
    const result = spawnSync('npm', ['publish', tarball, '--access', 'public', '--tag', 'latest'], { stdio: 'inherit' });
    if (result.status !== 0) throw new Error(`npm did not publish ${pkg.name}`);
    console.log(`Now add the trusted publisher: https://www.npmjs.com/package/${pkg.name}/access`);
  }
  if (!publish) console.log('Nothing was published. Run this again with --yes to publish.');
}

if (import.meta.main) await main();
