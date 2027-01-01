import { existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs';
import * as path from 'node:path';
import { withFakeHeft, type IFakeHeft } from './fakeHeft.spec.util.js';
import LicenseCheckerPlugin, { type ILicenseCheckerPluginOptions } from './LicenseCheckerPlugin.js';

const REPORT = 'temp/licenses.json';
const LOCK = 'node_modules/.package-lock.json';

/** A project with a package of each kind: MIT, a choice, no license. */
const PROJECT: Record<string, string> = {
  'package.json': JSON.stringify({ dependencies: { a: '1', b: '1' } }),
  'node_modules/a/package.json': JSON.stringify({ name: 'a', version: '1.0.0', license: 'MIT', dependencies: { c: '1' } }),
  'node_modules/b/package.json': JSON.stringify({ name: 'b', version: '2.0.0', license: '(ISC OR GPL-3.0-only)' }),
  'node_modules/c/package.json': JSON.stringify({ name: 'c', version: '3.0.0' }),
  [LOCK]: '{}'
};

const use = (
  options: ILicenseCheckerPluginOptions | undefined,
  work: (heft: IFakeHeft) => Promise<void>,
  files: Record<string, string> = PROJECT,
  production: boolean = false
): Promise<void> => withFakeHeft(new LicenseCheckerPlugin(), options, files, work, { production });

const read = ({ root }: IFakeHeft, file: string = REPORT): string => readFileSync(path.join(root, file), 'utf-8');

describe('LicenseCheckerPlugin', () => {
  it.each([false, true])('without options, only writes the report (production: %s)', async (production) => {
    await use(
      undefined,
      async (heft) => {
        await heft.run();
        expect(heft.errors).toEqual([]);
        expect(heft.lines).toEqual(['Found 3 production packages: MIT (1), (ISC OR GPL-3.0-only) (1), no license (1)', `Wrote ${REPORT}`]);
        expect(JSON.parse(read(heft))).toEqual({
          version: 1,
          packages: [
            { name: 'a', version: '1.0.0', license: 'MIT', neededBy: [] },
            { name: 'b', version: '2.0.0', license: '(ISC OR GPL-3.0-only)', neededBy: [] },
            { name: 'c', version: '3.0.0', license: null, neededBy: ['a'] }
          ],
          missing: []
        });
      },
      PROJECT,
      production
    );
  });

  it('writes the same report each time, without a path of this computer', async () => {
    await use({}, async (heft) => {
      await heft.run();
      const first = read(heft);
      await heft.run();
      expect(read(heft)).toBe(first);
      expect(first).not.toContain(path.basename(heft.root));
      expect(readdirSync(path.join(heft.root, 'temp'))).toEqual(['licenses.json']);
    });
  });

  it('fails for each license that is not allowed, and says how to go on', async () => {
    await use({ allowed: ['Apache-2.0'] }, async (heft) => {
      await heft.run();
      expect(heft.errors).toEqual([
        'The license "MIT" is not in "allowed": a 1.0.0. Add the license to "allowed", or a package to "exceptions", such as "a@1.0.0", or stop using what needs it.',
        expect.stringContaining('The license "(ISC OR GPL-3.0-only)" is not in "allowed": b 2.0.0.'),
        'c 3.0.0 (needed by a) has no license in its package.json. Read the files in node_modules/c, and if you accept its license, add "c@3.0.0" to "exceptions".'
      ]);
      expect(JSON.parse(read(heft)).packages[0].result).toBe('not-allowed');
    });
  });

  it('passes when every license is allowed or an exception', async () => {
    await use({ allowed: ['MIT', 'ISC'], exceptions: ['c@3.0.0'] }, async (heft) => {
      await heft.run();
      expect(heft.errors).toEqual([]);
      expect(heft.lines.at(-1)).toBe('Every package is allowed, 1 of them by "exceptions"');
      const results = (JSON.parse(read(heft)) as { packages: { result: string }[] }).packages.map(({ result }) => result);
      expect(results).toEqual(['allowed', 'allowed', 'exception']);
    });
  });

  it('accepts an exception by name, and tells which ones have no use', async () => {
    await use({ allowed: ['MIT', 'ISC'], exceptions: ['c', 'a', 'gone@1.0.0'] }, async (heft) => {
      await heft.run();
      expect(heft.errors).toEqual([]);
      expect(heft.lines).toContain('No package needs these entries of "exceptions", so you can remove them: a, gone@1.0.0');
    });
  });

  it('does not accept another version than the one in the exception', async () => {
    await use({ allowed: ['MIT', 'ISC'], exceptions: ['c@3.0.1'] }, async (heft) => {
      await heft.run();
      expect(heft.errors).toEqual([expect.stringContaining('c 3.0.0')]);
    });
  });

  it('says that exceptions do nothing without allowed', async () => {
    await use({ exceptions: ['c'] }, async (heft) => {
      await heft.run();
      expect(heft.errors).toEqual([]);
      expect(heft.lines.at(-1)).toContain('"exceptions" option does nothing');
    });
  });

  it('names at most five packages of one license', async () => {
    const all = ['a', 'b', 'c', 'd', 'e', 'f', 'g'];
    const files = Object.fromEntries(
      all.map((name) => [`node_modules/${name}/package.json`, JSON.stringify({ name, version: '1.0.0', license: 'GPL-3.0-only' })])
    );
    const project = JSON.stringify({ dependencies: Object.fromEntries(all.map((name) => [name, '1'])) });
    await use(
      { allowed: ['MIT'] },
      async (heft) => {
        await heft.run();
        expect(heft.errors).toEqual([expect.stringContaining(`e 1.0.0 and 2 more, which are in ${REPORT}.`)]);
      },
      { ...files, 'package.json': project }
    );
  });

  it('fails for a package that is not installed only when allowed is set', async () => {
    const { 'node_modules/c/package.json': _, ...files } = PROJECT;
    const message = 'c (needed by a) is not installed, so its license is not known. Install the packages again.';
    await use({}, async (heft) => {
      await heft.run();
      expect(heft.errors).toEqual([]);
      expect(heft.lines).toContain(message);
    }, files);
    await use({ allowed: ['MIT', 'ISC'] }, async (heft) => {
      await heft.run();
      expect(heft.errors).toEqual([message]);
      expect(JSON.parse(read(heft)).missing).toEqual([{ name: 'c', neededBy: ['a'] }]);
    }, files);
    await use({ allowed: ['MIT', 'ISC'], exceptions: ['c'] }, async (heft) => {
      await heft.run();
      expect(heft.errors).toEqual([]);
    }, files);
  });

  it.each([
    [{ allowed: [] }, /"allowed"/],
    [{ allowed: ['MIT OR ISC'] }, /"allowed"/],
    [{ exceptions: ['c@^3.0.0'] }, /"exceptions" option has "c@\^3\.0\.0"/],
    [{ exceptions: ['@microsoft/*'] }, /"exceptions" option has "@microsoft\/\*"/],
    [{ exceptions: [''] }, /"exceptions"/]
  ])('refuses %j before the build starts', async (options, message) => {
    await expect(use(options, async () => {})).rejects.toThrow(message);
  });

  it('writes the report to another file', async () => {
    await use({ reportFile: 'docs/third-party/licenses.json' }, async (heft) => {
      await heft.run();
      expect(read(heft, 'docs/third-party/licenses.json')).toContain('"a"');
      expect(existsSync(path.join(heft.root, REPORT))).toBe(false);
    });
  });

  it('does not replace a file that is not a report', async () => {
    await use({ reportFile: 'package.json' }, async (heft) => {
      await expect(heft.run()).rejects.toThrow(/^package\.json has other content, and is not replaced.*"reportFile"/);
      expect(read(heft, 'package.json')).toBe(PROJECT['package.json']);
    });
  });

  it.each([
    '{"packages":["mine"],"missing":[],"secret":1}',
    '{"version":1,"packages":["mine"],"missing":[]}',
    '{"packages":[],"missing":[]}',
    '{"version":"1","packages":[],"missing":[]}'
  ])('does not replace %s, which only looks like a report', async (text) => {
    await use({ reportFile: 'mine.json' }, async (heft) => {
      heft.write('mine.json', text);
      await expect(heft.run()).rejects.toThrow(/^mine\.json has other content/);
      expect(read(heft, 'mine.json')).toBe(text);
    });
  });

  it('tells about peers that are not installed, and passes', async () => {
    const files = {
      'package.json': JSON.stringify({ dependencies: { a: '1' } }),
      'node_modules/a/package.json': JSON.stringify({ name: 'a', version: '1.0.0', license: 'MIT', peerDependencies: { react: '*' } })
    };
    await use({ allowed: ['MIT'] }, async (heft) => {
      await heft.run();
      expect(heft.errors).toEqual([]);
      expect(heft.lines).toContain('These peer dependencies are not installed, so they are not in the report: react (needed by a)');
    }, files);
  });

  it('fails for a license of a package inside another one', async () => {
    const files = {
      'package.json': JSON.stringify({ dependencies: { a: '1' } }),
      'node_modules/a/package.json': JSON.stringify({ name: 'a', version: '1.0.0', license: 'MIT', bundleDependencies: ['b'] }),
      'node_modules/a/node_modules/b/package.json': JSON.stringify({ name: 'b', version: '1.0.0', license: 'GPL-3.0-only' })
    };
    await use({ allowed: ['MIT'] }, async (heft) => {
      await heft.run();
      expect(heft.errors).toEqual([expect.stringContaining('"GPL-3.0-only" is not in "allowed": b 1.0.0 (needed by a)')]);
    }, files);
  });

  it('prints texts from packages without control characters, and not at any length', async () => {
    const bad = '\u001b[2K\n\u007f\u009b\u202e\u2028Every package is allowed';
    const items: Record<string, object> = {
      a: { name: `a${bad}`, version: `1${bad}`, license: `GPL${bad}`, dependencies: { [`gone${bad}`]: '1' }, peerDependencies: { [`peer${bad}`]: '1' } },
      b: { name: 'b', version: '1.0.0', license: ['MIT-0', { other: bad }] },
      c: { name: 'c', version: '1.0.0', license: 'x'.repeat(200_000) },
      d: { name: `d${bad}`, version: '1.0.0' }
    };
    const files = Object.fromEntries(Object.entries(items).map(([name, json]) => [`node_modules/${name}/package.json`, JSON.stringify(json)]));
    files['package.json'] = JSON.stringify({ dependencies: { a: '1', b: '1', c: '1', d: '1', e: '1' } });
    files['node_modules/e/package.json'] = `{"x": ${bad}`;
    for (const options of [{}, { allowed: ['MIT'] }]) {
      await use(options, async (heft) => {
        await heft.run();
        const printed = [...heft.lines, ...heft.errors];
        expect(printed.join('')).toContain('GPL [2K Every package is allowed');
        expect(printed.join('')).not.toMatch(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u);
        expect(Math.max(...printed.map(({ length }) => length))).toBeLessThan(2000);
        // the report has all of it
        const { packages } = JSON.parse(read(heft)) as { packages: { license: string }[] };
        expect(packages.map(({ license }) => license)).toEqual(expect.arrayContaining([`GPL${bad}`, 'x'.repeat(200_000)]));
      }, files);
    }
  });

  it('fails for a broken package.json only when allowed is set', async () => {
    const files = { ...PROJECT, 'node_modules/a/node_modules/stray/package.json': '{' };
    const message = expect.stringMatching(/^Could not read node_modules\/a\/node_modules\/stray\/package\.json: .*Install the packages again\.$/);
    await use({}, async (heft) => {
      await heft.run();
      expect(heft.errors).toEqual([]);
      expect(heft.lines).toContainEqual(message);
      expect(JSON.parse(read(heft)).missing).toEqual([{ name: 'stray', neededBy: ['a'] }]);
    }, files);
    await use({ allowed: ['MIT', 'ISC'], exceptions: ['c'] }, async (heft) => {
      await heft.run();
      expect(heft.errors).toEqual([message]);
    }, files);
  });

  it('names the option when it cannot write the report', async () => {
    await use({ reportFile: 'temp' }, async (heft) => {
      mkdirSync(path.join(heft.root, 'temp'));
      await expect(heft.run()).rejects.toThrow(/^Could not write temp: .*"reportFile"/);
    });
  });

  it('in watch mode, checks again only after an install or a change of package.json', async () => {
    await use({ allowed: ['MIT', 'ISC'] }, async (heft) => {
      const c = JSON.stringify({ name: 'c', version: '3.0.0', license: 'MIT' });
      await heft.runIncremental();
      expect(heft.errors).toHaveLength(1);
      // in the middle of an install: the earlier error stays, and nothing is read
      heft.write('node_modules/c/package.json', c);
      await heft.runIncremental();
      expect(heft.errors).toHaveLength(1);
      expect(heft.lines).toEqual([]);
      heft.write(LOCK, '{"packages":{}}');
      await heft.runIncremental();
      expect(heft.errors).toEqual([]);
      expect(heft.lines).toContain('Every package is allowed');
      await heft.runIncremental();
      expect(heft.lines).toEqual([]);
      heft.write('package.json', JSON.stringify({ dependencies: { a: '1' } }));
      await heft.runIncremental();
      expect(JSON.parse(read(heft)).packages).toHaveLength(2);
    });
  });

  it('in watch mode, checks again after a round that failed', async () => {
    await use({}, async (heft) => {
      heft.write('package.json', '{');
      await heft.runIncremental();
      expect(heft.errors).toEqual([expect.stringContaining('Could not read package.json')]);
      await heft.runIncremental();
      expect(heft.errors).toHaveLength(1);
      heft.write('package.json', PROJECT['package.json']!);
      await heft.runIncremental();
      expect(heft.errors).toEqual([]);
      expect(heft.lines).toContain(`Wrote ${REPORT}`);
    });
  });
});
