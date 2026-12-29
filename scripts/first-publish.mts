import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { readReleaseConfig, releaseFromTag, type Release } from './released.mts';

// Sets up npm for each released package that npm does not have yet.
//
// npm adds a trusted publisher only to a package that exists, and drops
// one that has not published within 2 days. So this puts a release
// candidate on npm and adds the trusted publisher. The release workflow
// then publishes the real version, which proves the trusted publisher.
//
//   node scripts/first-publish.mts          shows what it would do
//   node scripts/first-publish.mts --yes    does it
//
// Only Andrew runs it with --yes. Steps: docs/releasing.md

const REPO = 'andrewconnell/heft-plugins';
const WAIT = 15 * 60 * 1000;

/** Tags of the released packages, which are past release-please's 0.0.0. */
export function releasedTags(manifest: Record<string, string>, config: Record<string, { component: string }>): string[] {
  return Object.entries(manifest)
    .filter(([, version]) => version !== '0.0.0')
    .map(([folder, version]) => `${config[folder]!.component}-v${version}`);
}

export interface Artifact {
  expired: boolean;
  workflow_run: { id: number; head_branch: string; head_repository_id: number; repository_id: number };
}

export interface WorkflowRun {
  path: string;
  event: string;
}

/**
 * Whether the release workflow on this repo's main made an artifact. A
 * fork's pull request can upload one with the same name, from a branch
 * that is also called main.
 */
export function isTrusted({ expired, workflow_run: from }: Artifact, run: WorkflowRun): boolean {
  return (
    !expired &&
    from.head_branch === 'main' &&
    from.head_repository_id === from.repository_id &&
    run.path === '.github/workflows/release.yml' &&
    (run.event === 'push' || run.event === 'workflow_dispatch')
  );
}

/** Changes an unpacked package into the release candidate of its version. */
export function makeCandidate(dir: string, release: Release): string {
  const path = join(dir, 'package.json');
  const pkg = JSON.parse(readFileSync(path, 'utf8')) as { name: string; version: string };
  if (pkg.name !== release.name || pkg.version !== release.version) {
    throw new Error(`The packed file is ${pkg.name}@${pkg.version}, and the release is ${release.name}@${release.version}`);
  }
  pkg.version = `${release.version}-rc.0`;
  writeFileSync(path, `${JSON.stringify(pkg, null, 2)}\n`);
  return pkg.version;
}

function run(command: string, args: string[]): string {
  const result = spawnSync(command, args, { encoding: 'utf8' });
  if (result.status !== 0) throw new Error(`${command} ${args.join(' ')} failed\n${result.stderr}`);
  return result.stdout;
}

/** Runs npm in the terminal, so that it can ask for a one-time password. */
function npm(args: string[]): void {
  if (spawnSync('npm', args, { stdio: 'inherit' }).status !== 0) throw new Error(`npm ${args.join(' ')} failed`);
}

async function isOnNpm(name: string): Promise<boolean> {
  const response = await fetch(`https://registry.npmjs.org/${name.replace('/', '%2f')}`, { signal: AbortSignal.timeout(10_000) });
  if (response.status !== 200 && response.status !== 404) {
    throw new Error(`npm answered ${response.status} for ${name}`);
  }
  return response.status === 200;
}

/** Repeats a check until it is true. Returns false when time runs out. */
export async function waitUntil(check: () => Promise<boolean>, timeout: number, interval: number): Promise<boolean> {
  const end = Date.now() + timeout;
  for (;;) {
    if (await check()) return true;
    if (Date.now() + interval > end) return false;
    await sleep(interval);
  }
}

/** Downloads the file that the release workflow built, and unpacks it. */
function download({ tag }: Release): string {
  const { artifacts } = JSON.parse(run('gh', ['api', `repos/${REPO}/actions/artifacts?name=${tag}`])) as {
    artifacts: Artifact[];
  };
  const found = artifacts.find((artifact) => {
    const path = `repos/${REPO}/actions/runs/${artifact.workflow_run.id}`;
    return isTrusted(artifact, JSON.parse(run('gh', ['api', path])) as WorkflowRun);
  });
  if (!found) throw new Error(`No packed file for ${tag}. Run the Release workflow by hand with this tag first.`);

  const dir = mkdtempSync(join(tmpdir(), 'first-publish-'));
  run('gh', ['run', 'download', String(found.workflow_run.id), '--repo', REPO, '--name', tag, '--dir', dir]);
  const [tarball] = readdirSync(dir).filter((file) => file.endsWith('.tgz'));
  if (!tarball) throw new Error(`The artifact ${tag} holds no package`);
  mkdirSync(join(dir, 'out'));
  run('tar', ['-xzf', join(dir, tarball), '-C', join(dir, 'out')]);
  return join(dir, 'out/package');
}

async function main(): Promise<void> {
  const root = join(import.meta.dirname, '..');
  const config = readReleaseConfig(root);
  const manifest = JSON.parse(readFileSync(join(root, '.release-please-manifest.json'), 'utf8')) as Record<string, string>;

  const pending: Release[] = [];
  for (const tag of releasedTags(manifest, config)) {
    const release = releaseFromTag(tag, config);
    if (!(await isOnNpm(release.name))) pending.push(release);
  }
  if (pending.length === 0) {
    console.log('Every released package is on npm.');
    return;
  }

  const yes = process.argv.includes('--yes');
  // `npm trust` needs 11.15.0
  const [major = 0, minor = 0] = run('npm', ['--version']).split('.').map(Number);
  if (yes && (major < 11 || (major === 11 && minor < 15))) {
    throw new Error('This needs npm 11.15.0 or later: npm install -g npm@latest');
  }

  const published: string[] = [];
  const problems: string[] = [];
  // at once, because someone may stop the script while it waits
  const report = (problem: string): void => {
    problems.push(problem);
    console.error(`\n${problem}\n`);
  };
  for (const release of pending) {
    // one package that fails must not stop the others
    try {
      const dir = download(release);
      const candidate = makeCandidate(dir, release);
      console.log(`${release.name}@${candidate}: ${dir}`);
      if (!yes) continue;
      npm(['publish', dir, '--ignore-scripts', '--access', 'public', '--tag', 'next']);
    } catch (error) {
      report(`${release.name} is not published: ${(error as Error).message}\nFix this, and run this script again.`);
      continue;
    }
    published.push(release.name);
    const trust = ['trust', 'github', release.name, '--repo', REPO, '--file', 'release.yml', '--env', 'npm-publish', '--allow-publish'];
    try {
      npm([...trust, '--yes']);
    } catch {
      // this script skips the package once npm shows it
      report(`${release.name} has no trusted publisher. Add it before you run its publish job again:\n  npm ${trust.join(' ')}`);
    }
  }

  if (published.length > 0) {
    // npm shows a new package only after some minutes. Until then the
    // publish job fails, because it does not find the package.
    console.log(
      'Waiting until npm shows each package, which can take some minutes. If you stop here, wait until ' +
        '`npm view <package> version` answers before you run the publish jobs again.'
    );
    await Promise.all(
      published.map(async (name) => {
        let last = '';
        const check = async (): Promise<boolean> => {
          last = '';
          return isOnNpm(name).catch((error: Error) => {
            last = ` (${error.message})`;
            return false;
          });
        };
        if (await waitUntil(check, WAIT, 10_000)) console.log(`npm shows ${name}`);
        else report(`npm does not show ${name} yet${last}. Wait until \`npm view ${name} version\` answers.`);
      })
    );
  }

  if (problems.length > 0) {
    process.exitCode = 1;
    console.error(`\nFix first:\n\n${problems.join('\n\n')}`);
  }
  if (published.length > 0) {
    console.log(
      `\n${problems.length > 0 ? 'After that' : 'Now'}, run the failed publish jobs again, within 2 days: ` +
        '"Re-run failed jobs" on each release\'s workflow run.'
    );
  } else if (!yes && problems.length === 0) {
    console.log('Nothing was published. Run this again with --yes to do it.');
  }
}

if (import.meta.main) await main();
