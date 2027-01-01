import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import { pathToFileURL } from 'node:url';
import { findTag, pickTag } from './gitTag.js';

describe('pickTag', () => {
  const pick = (names: string[], packageName: string = '@contoso/app'): string | undefined => pickTag(names, packageName)?.name;

  it('takes the highest version, with or without a "v"', () => {
    expect(pick(['v1.9.0', 'v1.10.0', '1.2.0'])).toBe('v1.10.0');
    expect(pick(['v1.0.0-beta.1', '1.0.0'])).toBe('1.0.0');
    expect(pick(['v2.0.0-beta.1', 'v1.0.0'])).toBe('v2.0.0-beta.1');
  });

  it('ignores other tags', () => {
    expect(pick(['', 'latest', 'v9', 'v9.1', 'v9.1.2.3', 'V9.0.0', 'vv9.0.0', 'release-9.0.0', 'other@9.0.0', 'my-app-v9.0.0'])).toBeUndefined();
  });

  it('prefers the tags of the package, in every form', () => {
    for (const tag of ['app@1.0.0', '@contoso/app@1.0.0', 'app-v1.0.0', 'app-1.0.0', 'app/v1.0.0', '@contoso/app/v1.0.0']) {
      expect(pick(['v3.0.0', 'other@4.0.0', tag])).toBe(tag);
    }
  });

  it('works for a project without a name', () => {
    expect(pick(['v1.0.0', '@2.0.0'], '')).toBe('v1.0.0');
  });
});

describe('findTag', () => {
  let folder: string;
  let repo: string;
  const git = (cwd: string, ...args: string[]): void => {
    const settings = ['user.name=test', 'user.email=test@example.com', 'commit.gpgsign=false', 'tag.gpgsign=false', 'core.hooksPath=/dev/null'];
    execFileSync('git', [...settings.flatMap((setting) => ['-c', setting]), ...args], { cwd, stdio: 'pipe' });
  };
  // Commits with the same parent, message and second are one commit.
  let commits = 0;
  const commit = (): void => git(repo, 'commit', '--allow-empty', '-m', `test ${++commits}`);

  beforeEach(() => {
    folder = mkdtempSync(path.join(tmpdir(), 'git-tag-'));
    repo = path.join(folder, 'repo');
    mkdirSync(repo);
    git(repo, 'init', '-b', 'main');
  });
  afterEach(() => rmSync(folder, { recursive: true }));

  it('finds a tag in the history, annotated or not, and not one on another branch', async () => {
    commit();
    git(repo, 'tag', 'v1.0.0');
    commit();
    git(repo, 'tag', '-a', 'v1.1.0', '-m', 'test');
    git(repo, 'checkout', '-b', 'next');
    commit();
    git(repo, 'tag', 'v2.0.0');
    git(repo, 'checkout', 'main');
    commit();
    expect(await findTag(repo, 'app')).toMatchObject({ name: 'v1.1.0', full: '1.1.0', shallow: false });
  });

  it('works in a folder of the repo, and ignores settings for the output of git', async () => {
    commit();
    for (const tag of ['v1.0.0', 'v1.1.0']) git(repo, 'tag', tag);
    git(repo, 'config', 'column.ui', 'always');
    git(repo, 'config', 'color.ui', 'always');
    const project = path.join(repo, 'apps/app');
    mkdirSync(project, { recursive: true });
    expect((await findTag(project, 'app')).name).toBe('v1.1.0');
  });

  it('does not run text from a tag or a name', async () => {
    commit();
    git(repo, 'tag', 'app;touch${IFS}x');
    await expect(findTag(repo, '$(touch x)')).rejects.toThrow('no tag with a version');
  });

  it('says that there is no tag', async () => {
    commit();
    await expect(findTag(repo, 'app')).rejects.toThrow('no tag with a version, such as v1.2.3, is in the history of the current commit. Create one');
  });

  it('says that a clone is shallow, and uses a tag that it has', async () => {
    commit();
    git(repo, 'tag', 'v1.0.0');
    commit();
    const clone = path.join(folder, 'clone');
    git(folder, 'clone', '--depth=1', pathToFileURL(repo).href, clone);
    await expect(findTag(clone, 'app')).rejects.toThrow('this clone is shallow');
    git(repo, 'tag', 'v1.1.0');
    git(clone, 'fetch', '--depth=1', 'origin', 'tag', 'v1.1.0');
    expect(await findTag(clone, 'app')).toMatchObject({ name: 'v1.1.0', shallow: true });
  });

  it('passes on what Git says', async () => {
    await expect(findTag(repo, 'app')).rejects.toThrow(/^Git failed: .*HEAD/);
    const before = process.env['GIT_DIR'];
    // Otherwise Git could find a repo above the temporary folder.
    process.env['GIT_DIR'] = path.join(folder, 'none');
    try {
      await expect(findTag(folder, 'app')).rejects.toThrow(/^Git failed: .*not a git repository/);
    } finally {
      if (before === undefined) delete process.env['GIT_DIR'];
      else process.env['GIT_DIR'] = before;
    }
  });

  it('says that Git is not installed', async () => {
    const before = process.env['PATH'];
    process.env['PATH'] = folder;
    try {
      await expect(findTag(repo, 'app')).rejects.toThrow('Git is not installed, or is not in PATH');
    } finally {
      process.env['PATH'] = before;
    }
  });
});
