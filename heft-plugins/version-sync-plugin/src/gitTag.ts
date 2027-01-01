import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { compareVersions, parseVersion, type IVersion } from './versions.js';

const execFileAsync = promisify(execFile);

export interface ITag {
  name: string;
  /** The version in the tag, with its build metadata. */
  full: string;
  version: IVersion;
}

/** Runs Git without a shell, and only to read. */
async function git(cwd: string, ...args: string[]): Promise<string> {
  try {
    // Git's own messages become part of the plugin's, so ask for English.
    const env = { ...process.env, LC_ALL: 'C' };
    return (await execFileAsync('git', args, { cwd, env, maxBuffer: 64 * 1024 * 1024, windowsHide: true })).stdout.trim();
  } catch (error) {
    const { code, stderr, message } = error as NodeJS.ErrnoException & { stderr?: string };
    if (code === 'ENOENT') throw new Error('Git is not installed, or is not in PATH');
    throw new Error(`Git failed: ${stderr?.trim() || message}`);
  }
}

/** The text before the version in the tags of one package in a monorepo. */
function ownPrefixes(packageName: string): string[] {
  const names = new Set([packageName, packageName.replace(/^@[^/]*\//, '')]);
  return [...names].filter(Boolean).flatMap((name) => ['@', '-', '/'].map((separator) => name + separator));
}

function readTag(name: string, prefix: string): ITag | undefined {
  if (!name.startsWith(prefix)) return undefined;
  const full = name.slice(prefix.length).replace(/^v/, '');
  const version = parseVersion(full);
  return version && { name, full, version };
}

/** Returns the tag with the highest version. */
export function pickTag(names: string[], packageName: string): ITag | undefined {
  const withPrefix = (prefix: string): ITag[] => names.map((name) => readTag(name, prefix)).filter((tag) => tag !== undefined);
  const own = ownPrefixes(packageName).flatMap(withPrefix);
  const tags = own.length > 0 ? own : withPrefix('');
  return tags.sort((a, b) => compareVersions(b.version, a.version))[0];
}

/**
 * Finds the tag in the history of the current commit, or throws. In a
 * shallow clone, a higher tag can be missing.
 */
export async function findTag(root: string, packageName: string): Promise<ITag & { shallow: boolean }> {
  // `git tag` would follow the user's settings for columns and order.
  const names = await git(root, 'for-each-ref', '--merged=HEAD', '--format=%(refname:strip=2)', 'refs/tags');
  const tag = pickTag(names.split('\n'), packageName);
  const shallow = (await git(root, 'rev-parse', '--is-shallow-repository')) === 'true';
  if (tag) return { ...tag, shallow };
  throw new Error(
    shallow
      ? 'this clone is shallow, and the commits that it has have no version tag. Fetch the full history and the tags, such as with "fetch-depth: 0" for actions/checkout'
      : 'no tag with a version, such as v1.2.3, is in the history of the current commit. Create one, or fetch the tags with "git fetch --tags"'
  );
}
