import { execFileSync } from 'node:child_process';
import { chmodSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import * as path from 'node:path';
import VersionSyncPlugin, { type IVersionSyncPluginOptions } from './VersionSyncPlugin.js';
import { withFakeHeft, type IFakeHeft, type IFakeHeftSetup } from './fakeHeft.spec.util.js';

const SOLUTION = 'config/package-solution.json';

const project = (version: string, solutionVersion: string): Record<string, string> => ({
  'package.json': JSON.stringify({ name: 'app', version }, undefined, 2),
  [SOLUTION]: JSON.stringify({ solution: { version: solutionVersion, features: [{ version: '7.7.7.7' }] } }, undefined, 2)
});

const use = (
  options: IVersionSyncPluginOptions | undefined,
  files: Record<string, string>,
  test: (heft: IFakeHeft) => Promise<void>,
  setup?: IFakeHeftSetup
): Promise<void> => withFakeHeft(new VersionSyncPlugin(), options, files, test, setup);

const text = (heft: IFakeHeft, file: string): string => readFileSync(path.join(heft.root, file), 'utf-8');

function tag(root: string, name: string): void {
  const git = (...args: string[]): void => {
    const settings = ['user.name=test', 'user.email=test@example.com', 'commit.gpgsign=false', 'tag.gpgsign=false', 'core.hooksPath=/dev/null'];
    execFileSync('git', [...settings.flatMap((setting) => ['-c', setting]), ...args], { cwd: root, stdio: 'pipe' });
  };
  git('init');
  git('commit', '--allow-empty', '-m', 'test');
  git('tag', name);
}

describe('VersionSyncPlugin', () => {
  it.each([
    ['1.2.3', '1.2.3.0'],
    ['1.2.3', '1.2.3.45'],
    ['1.2.3-beta.1', '1.2.3.0'],
    ['1.2.3+build.5', '1.2.3.0']
  ])('passes with %s and %s', async (version, solutionVersion) => {
    await use(undefined, project(version, solutionVersion), async (heft) => {
      await heft.run();
      expect(heft).toMatchObject({ errors: [], warnings: [] });
      expect(heft.lines).toEqual([`The versions match: ${version} in package.json, ${solutionVersion} in ${SOLUTION}`]);
    });
  });

  it.each([false, true])('fails when the versions differ, and changes nothing (production: %s)', async (production) => {
    const files = project('1.2.3', '1.2.2.0');
    await use(
      undefined,
      files,
      async (heft) => {
        await heft.run();
        expect(heft.errors).toEqual([
          '"solution.version" in config/package-solution.json is "1.2.2.0", and the version in package.json is 1.2.3. ' +
            'Set "solution.version" to "1.2.3.0", correct package.json, or set the "fix" option in config/heft.json to true.'
        ]);
        expect(heft.warnings).toEqual([]);
        for (const [file, before] of Object.entries(files)) expect(text(heft, file)).toBe(before);
      },
      { production }
    );
  });

  it.each(['1.2.3', '1.2.3.0-beta.1', 'x'])('fails for a solution version that is not four numbers: %s', async (version) => {
    await use(undefined, project('1.2.3', version), async (heft) => {
      await heft.run();
      expect(heft.errors).toHaveLength(1);
    });
  });

  it('only warns about the versions of a new project, with the defaults', async () => {
    for (const options of [undefined, {}, { fix: false, source: 'package.json' } as const]) {
      await use(options, project('0.0.1', '1.0.0.0'), async (heft) => {
        await heft.run();
        expect(heft.errors).toEqual([]);
        expect(heft.warnings).toEqual([expect.stringContaining('set "version" in package.json to "1.0.0"')]);
      });
    }
  });

  it.each([
    ['0.0.1', '1.0.0.1'],
    ['0.0.1-beta', '1.0.0.0'],
    ['0.0.2', '1.0.0.0'],
    ['1.0.0', '0.0.1.0']
  ])('fails for anything near the versions of a new project: %s and %s', async (version, solutionVersion) => {
    await use(undefined, project(version, solutionVersion), async (heft) => {
      await heft.run();
      expect(heft.warnings).toEqual([]);
      expect(heft.errors).toHaveLength(1);
    });
  });

  it('logs one line for a project without a solution', async () => {
    await use(undefined, { 'package.json': '{}' }, async (heft) => {
      await heft.run();
      expect(heft.lines).toEqual(['Nothing to check: there is no config/package-solution.json.']);
    });
  });

  it.each([
    [{ ...project('1', '1.0.0.0') }, '"version" in package.json is "1", which is not a version such as 1.2.3'],
    [{ ...project('1.0.0', '1.0.0.0'), 'package.json': '{}' }, 'package.json has no "version"'],
    [{ ...project('1.2.3', ''), [SOLUTION]: '{ "solution": {} }' }, 'config/package-solution.json has no "version" in "solution". Add "version": "1.2.3.0"'],
    [{ ...project('1.2.3', ''), [SOLUTION]: '{\n  "solution": ]' }, 'Could not read config/package-solution.json: it is not valid JSON: ValueExpected on line 2']
  ])('fails and names the file that it cannot use', async (files, message) => {
    await use({ fix: true }, files, async (heft) => {
      await expect(heft.run()).rejects.toThrow(message);
    });
  });

  describe('fix', () => {
    it('writes the solution, also for a new project, and leaves package.json', async () => {
      const files = project('0.0.1', '1.0.0.0');
      await use({ fix: true }, files, async (heft) => {
        await heft.run();
        expect(heft.errors).toEqual([]);
        expect(heft.lines).toEqual(['Changed "solution.version" in config/package-solution.json from 1.0.0.0 to 0.0.1.0']);
        expect(text(heft, SOLUTION)).toBe(files[SOLUTION]!.replace('1.0.0.0', '0.0.1.0'));
        expect(text(heft, 'package.json')).toBe(files['package.json']);
      });
    });

    it('changes nothing but the version', async () => {
      const before =
        '\uFEFF// é "version": "1.0.0.0"\r\n{\r\n\t"version": "1.0.0.0", /* a */\r\n\t"solution" : {\r\n\t\t"features": [ { "version": "1.0.0.0" } ],\r\n' +
        '\t\t"version" :  "1.0.0.0", // mine\r\n\t}\r\n}';
      await use({ fix: true }, { ...project('1.2.3-rc.1', ''), [SOLUTION]: before }, async (heft) => {
        await heft.run();
        expect(text(heft, SOLUTION)).toBe(before.replace('"version" :  "1.0.0.0"', '"version" :  "1.2.3.0"'));
      });
    });

    it('keeps the fourth number, and does not write, when the rest matches', async () => {
      await use({ fix: true }, project('1.2.3', '1.2.3.9'), async (heft) => {
        const { mtimeMs } = statSync(path.join(heft.root, SOLUTION));
        await heft.run();
        expect(text(heft, SOLUTION)).toContain('1.2.3.9');
        expect(statSync(path.join(heft.root, SOLUTION)).mtimeMs).toBe(mtimeMs);
      });
    });

    it.each(['2.0.0', '2.0', '2.0.0.0.0', '2.0.0-beta.1'])('warns and is not suggested for %s, which is higher', async (solutionVersion) => {
      await use({ fix: true }, project('1.0.0', solutionVersion), async (heft) => {
        await heft.run();
        expect(heft.errors).toEqual([]);
        expect(heft.warnings).toEqual([expect.stringContaining(`from ${solutionVersion} to 1.0.0.0. SharePoint does not upgrade`)]);
      });
      await use(undefined, project('1.0.0', solutionVersion), async (heft) => {
        await heft.run();
        expect(heft.errors).toEqual([expect.stringMatching(/is 1.0.0, which is lower. Correct package.json, or set "solution.version" to "1.0.0.0".$/)]);
      });
    });

    it('does not change a file that is not UTF-8', async () => {
      await use({ fix: true }, project('1.2.3', '1.0.0.0'), async (heft) => {
        const bytes = Buffer.from(text(heft, SOLUTION).replace('7.7.7.7', 'é'), 'latin1');
        writeFileSync(path.join(heft.root, SOLUTION), bytes);
        await expect(heft.run()).rejects.toThrow('Could not read config/package-solution.json: it is not UTF-8 text');
        expect(readFileSync(path.join(heft.root, SOLUTION))).toEqual(bytes);
      });
    });

    it('fails when it cannot write', async () => {
      const files = project('1.2.3', '1.0.0.0');
      await use({ fix: true }, files, async (heft) => {
        chmodSync(path.join(heft.root, SOLUTION), 0o444);
        await expect(heft.run()).rejects.toThrow(/^Could not write config\/package-solution.json, which still has 1.0.0.0: EACCES.*"fix" option/);
        expect(text(heft, SOLUTION)).toBe(files[SOLUTION]);
        expect(readdirSync(path.join(heft.root, 'config'))).toEqual(['package-solution.json']);
      });
    });

    it('warns when it lowers the version, and only then', async () => {
      await use({ fix: true }, project('1.2.3', '1.3.0.0'), async (heft) => {
        await heft.run();
        expect(heft.errors).toEqual([]);
        expect(heft.warnings).toEqual([
          '"fix" lowered "solution.version" in config/package-solution.json from 1.3.0.0 to 1.2.3.0. SharePoint does not upgrade a solution to a lower version. ' +
            'If this is wrong, restore the file, and set the right version in package.json.'
        ]);
      });
      for (const solutionVersion of ['1.2.2.9', 'x']) {
        await use({ fix: true }, project('1.2.3', solutionVersion), async (heft) => {
          await heft.run();
          expect(heft.warnings).toEqual([]);
        });
      }
    });
  });

  describe('git-tag', () => {
    it('compares both files with the tag', async () => {
      await use({ source: 'git-tag' }, project('1.2.3', '1.2.3.4'), async (heft) => {
        tag(heft.root, 'v1.2.3');
        await heft.run();
        expect(heft.errors).toEqual([]);
        expect(heft.lines).toEqual([`The versions match: 1.2.3 in package.json, 1.2.3.4 in ${SOLUTION}, and the Git tag v1.2.3`]);
      });
      await use({ source: 'git-tag' }, project('0.0.1', '1.0.0.0'), async (heft) => {
        tag(heft.root, 'app@1.2.3-beta.1');
        await heft.run();
        expect(heft.warnings).toEqual([]);
        expect(heft.errors).toEqual([
          expect.stringMatching(/^"version" in package.json is "0.0.1", and the version in the Git tag app@1.2.3-beta.1 is .* Set "version" to "1.2.3-beta.1", create the tag/),
          expect.stringMatching(/^"solution.version" in config.* Set "solution.version" to "1.2.3.0"/)
        ]);
      });
    });

    it('wants the prerelease in package.json, and not the build metadata', async () => {
      await use({ source: 'git-tag' }, project('1.2.3', '1.2.3.0'), async (heft) => {
        tag(heft.root, 'v1.2.3-beta.1');
        await heft.run();
        expect(heft.errors).toHaveLength(1);
      });
      await use({ source: 'git-tag' }, project('1.2.3', '1.2.3.0'), async (heft) => {
        tag(heft.root, 'v1.2.3+5');
        await heft.run();
        expect(heft.errors).toEqual([]);
      });
    });

    it('with fix, writes both files', async () => {
      const files = project('0.0.1', '1.0.0.0');
      await use({ source: 'git-tag', fix: true }, files, async (heft) => {
        tag(heft.root, 'v1.2.3-beta.1');
        await heft.run();
        expect(heft.errors).toEqual([]);
        expect(heft.lines).toHaveLength(2);
        expect(text(heft, 'package.json')).toBe(files['package.json']!.replace('0.0.1', '1.2.3-beta.1'));
        expect(text(heft, SOLUTION)).toBe(files[SOLUTION]!.replace('1.0.0.0', '1.2.3.0'));
      });
    });

    it('warns and does not suggest fix for an unusual version in package.json that is higher', async () => {
      await use({ source: 'git-tag', fix: true }, project('v9.0.0', '1.2.3.0'), async (heft) => {
        tag(heft.root, 'v1.2.3');
        await heft.run();
        expect(heft.errors).toEqual([]);
        expect(heft.warnings).toEqual([expect.stringMatching(/^"fix" lowered "version" in package.json from v9.0.0 to 1.2.3. SharePoint/)]);
      });
      await use({ source: 'git-tag' }, project('v9.0.0', '1.2.3.0'), async (heft) => {
        tag(heft.root, 'v1.2.3');
        await heft.run();
        expect(heft.errors).toEqual([expect.stringMatching(/is 1.2.3, which is lower. Create the tag for the new version, or set "version" to "1.2.3".$/)]);
      });
    });

    it('with fix, warns for each file that goes back to the last tag', async () => {
      await use({ source: 'git-tag', fix: true }, project('1.3.0', '1.3.0.0'), async (heft) => {
        tag(heft.root, 'v1.2.3');
        await heft.run();
        expect(heft.errors).toEqual([]);
        expect(heft.warnings).toEqual([
          expect.stringMatching(/^"fix" lowered "version" in package.json from 1.3.0 to 1.2.3. SharePoint .* create the tag for the new version before you build/),
          expect.stringMatching(/^"fix" lowered "solution.version" in .* from 1.3.0.0 to 1.2.3.0. SharePoint /)
        ]);
      });
    });

    it('does not suggest fix when that lowers a version', async () => {
      await use({ source: 'git-tag' }, project('1.3.0', '1.2.2.0'), async (heft) => {
        tag(heft.root, 'v1.2.3');
        await heft.run();
        expect(heft.errors).toEqual([
          '"version" in package.json is "1.3.0", and the version in the Git tag v1.2.3 is 1.2.3, which is lower. Create the tag for the new version, or set "version" to "1.2.3".',
          '"solution.version" in config/package-solution.json is "1.2.2.0", and the version in the Git tag v1.2.3 is 1.2.3. Set "solution.version" to "1.2.3.0", or create the tag for the new version.'
        ]);
      });
      await use(undefined, project('1.2.3', '1.3.0.0'), async (heft) => {
        await heft.run();
        expect(heft.errors).toEqual([expect.stringMatching(/is 1.2.3, which is lower. Correct package.json, or set "solution.version" to "1.2.3.0".$/)]);
      });
    });

    it('says which file was changed when the second one cannot be', async () => {
      const files = project('0.0.1', '1.0.0.0');
      await use({ source: 'git-tag', fix: true }, files, async (heft) => {
        tag(heft.root, 'v1.2.3');
        chmodSync(path.join(heft.root, SOLUTION), 0o444);
        await expect(heft.run()).rejects.toThrow(
          /^package.json was changed to 1.2.3, and config\/package-solution.json was not. Could not write config\/package-solution.json, which still has 1.0.0.0: EACCES/
        );
        expect(text(heft, 'package.json')).toContain('1.2.3');
        expect(text(heft, SOLUTION)).toBe(files[SOLUTION]);
      });
    });

    it('fails when Heft still has the old version after a fix', async () => {
      await use(
        { source: 'git-tag', fix: true },
        project('0.0.1', '1.0.0.0'),
        async (heft) => {
          tag(heft.root, 'v1.2.3');
          await expect(heft.run()).rejects.toThrow(/^Changed package.json, and this build still has the old version: Heft has 0.0.1. Run the build again.$/);
          expect(text(heft, SOLUTION)).toContain('1.2.3.0');
        },
        { staleVersion: '0.0.1' }
      );
    });

    it('warns in a shallow clone, also when the versions match', async () => {
      await use({ source: 'git-tag' }, project('1.2.3', '1.2.3.0'), async (heft) => {
        tag(heft.root, 'v1.2.3');
        const head = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: heft.root, encoding: 'utf-8' });
        heft.write('.git/shallow', head);
        await heft.run();
        expect(heft.errors).toEqual([]);
        expect(heft.warnings).toEqual([expect.stringMatching(/^This clone is shallow, so a higher tag than v1.2.3 can be missing. .*"fetch-depth: 0"/)]);
      });
    });

    it('names the option when there is no tag', async () => {
      await use({ source: 'git-tag' }, project('1.2.3', '1.2.3.0'), async (heft) => {
        tag(heft.root, 'latest');
        await expect(heft.run()).rejects.toThrow('The "source" option is "git-tag", and the version could not be read: no tag with a version');
      });
    });
  });

  describe('watch mode', () => {
    it('does not forget that Heft still has the old version', async () => {
      await use(
        { source: 'git-tag', fix: true },
        project('0.0.1', '1.0.0.0'),
        async (heft) => {
          tag(heft.root, 'v1.2.3');
          chmodSync(path.join(heft.root, SOLUTION), 0o444);
          await heft.runIncremental();
          expect(heft.errors).toEqual([expect.stringContaining('package.json was changed to 1.2.3')]);
          chmodSync(path.join(heft.root, SOLUTION), 0o644);
          // First with one file left to write, and then with none.
          for (let round = 0; round < 2; round++) {
            await heft.runIncremental();
            expect(heft.errors).toEqual([expect.stringContaining('this build still has the old version')]);
          }
        },
        { staleVersion: '0.0.1' }
      );
    });

    it('checks again only when a version file changed, and repeats an error', async () => {
      await use(undefined, project('1.2.3', '1.2.2.0'), async (heft) => {
        await heft.runIncremental();
        expect(heft.errors).toHaveLength(1);
        expect(heft.watched).toEqual(['package.json', SOLUTION]);
        await heft.runIncremental();
        expect(heft.errors).toHaveLength(1);

        heft.write(SOLUTION, project('1.2.3', '1.2.3.0')[SOLUTION]!);
        await heft.runIncremental();
        expect(heft.errors).toEqual([]);
        expect(heft.lines).toHaveLength(1);
        await heft.runIncremental();
        expect(heft.lines).toEqual([]);
      });
    });

    it('checks again after a run that failed to read a file', async () => {
      await use(undefined, { ...project('1.2.3', '1.2.3.0'), 'package.json': '{' }, async (heft) => {
        for (let round = 0; round < 2; round++) {
          await heft.runIncremental();
          expect(heft.errors).toEqual([expect.stringContaining('Could not read package.json')]);
        }
      });
    });

    it('with fix, does nothing in the run that its own change starts', async () => {
      await use({ fix: true }, project('1.2.3', '1.0.0.0'), async (heft) => {
        await heft.runIncremental();
        expect(heft.lines).toHaveLength(1);
        await heft.runIncremental();
        expect(heft.lines).toEqual([]);

        heft.write('package.json', project('1.3.0', '')['package.json']!);
        await heft.runIncremental();
        expect(heft.lines).toEqual(['Changed "solution.version" in config/package-solution.json from 1.2.3.0 to 1.3.0.0']);
        await heft.runIncremental();
        expect(heft.lines).toEqual([]);
      });
    });
  });
});
