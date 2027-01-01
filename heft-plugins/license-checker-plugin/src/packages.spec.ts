import { mkdirSync, symlinkSync } from 'node:fs';
import * as path from 'node:path';
import LicenseCheckerPlugin from './LicenseCheckerPlugin.js';
import { withFakeHeft } from './fakeHeft.spec.util.js';
import { findPackages, type IPackages } from './packages.js';

type Json = Record<string, unknown>;

/** Reads a project, with each package.json by folder, and links from one folder to another. */
async function find(project: Json, installed: Record<string, Json>, links: Record<string, string> = {}): Promise<IPackages> {
  const files = Object.fromEntries(Object.entries(installed).map(([folder, json]) => [`${folder}/package.json`, JSON.stringify(json)]));
  let result: IPackages | undefined;
  await withFakeHeft(new LicenseCheckerPlugin(), {}, { ...files, 'package.json': JSON.stringify(project) }, async ({ root }) => {
    for (const [from, to] of Object.entries(links)) {
      mkdirSync(path.dirname(path.join(root, from)), { recursive: true });
      symlinkSync(path.join(root, to), path.join(root, from), 'junction');
    }
    result = findPackages(root);
  });
  return result!;
}

const names = ({ packages }: IPackages): string[] => packages.map(({ name, version }) => `${name}@${version}`);
const pkg = (name: string, version: string, more: Json = {}): Json => ({ name, version, license: 'MIT', ...more });

describe('findPackages', () => {
  it('finds what the dependencies need, and no development packages', async () => {
    const found = await find(
      { dependencies: { a: '1' }, devDependencies: { dev: '1' } },
      {
        'node_modules/a': pkg('a', '1.0.0', { dependencies: { '@x/b': '1' }, devDependencies: { dev: '1' } }),
        'node_modules/@x/b': pkg('@x/b', '1.0.0', { dependencies: { c: '1' } }),
        'node_modules/c': pkg('c', '1.0.0'),
        'node_modules/dev': pkg('dev', '1.0.0'),
        'node_modules/extraneous': pkg('extraneous', '1.0.0')
      }
    );
    expect(names(found)).toEqual(['@x/b@1.0.0', 'a@1.0.0', 'c@1.0.0']);
    expect(found.packages.map(({ neededBy }) => neededBy)).toEqual([['a'], [], ['a', '@x/b']]);
    expect(found.missing).toEqual([]);
  });

  it('finds each version, and lists one that is installed twice only once', async () => {
    const found = await find(
      { dependencies: { a: '1', b: '1', c: '2' } },
      {
        'node_modules/a': pkg('a', '1.0.0', { dependencies: { c: '1' } }),
        'node_modules/a/node_modules/c': pkg('c', '1.0.0'),
        'node_modules/b': pkg('b', '1.0.0', { dependencies: { c: '1' } }),
        'node_modules/b/node_modules/c': pkg('c', '1.0.0'),
        'node_modules/c': pkg('c', '2.0.0')
      }
    );
    expect(names(found)).toEqual(['a@1.0.0', 'b@1.0.0', 'c@1.0.0', 'c@2.0.0']);
  });

  it('follows a cycle once, also one through the project', async () => {
    const found = await find(
      { name: 'project', dependencies: { a: '1' } },
      {
        'node_modules/a': pkg('a', '1.0.0', { dependencies: { b: '1' } }),
        'node_modules/b': pkg('b', '1.0.0', { dependencies: { a: '1', project: '1' } })
      },
      { 'node_modules/project': '.' }
    );
    expect(names(found)).toEqual(['a@1.0.0', 'b@1.0.0']);
  });

  it('counts optional and peer dependencies when they are installed', async () => {
    const found = await find(
      { dependencies: { a: '1' }, optionalDependencies: { opt: '1', other: '1' } },
      {
        'node_modules/a': pkg('a', '1.0.0', {
          // old versions of npm list an optional one twice
          dependencies: { fsevents: '1' },
          optionalDependencies: { fsevents: '1' },
          peerDependencies: { peer: '1', 'no-peer': '1' }
        }),
        'node_modules/opt': pkg('opt', '1.0.0'),
        'node_modules/peer': pkg('peer', '1.0.0')
      }
    );
    expect(names(found)).toEqual(['a@1.0.0', 'opt@1.0.0', 'peer@1.0.0']);
    expect(found.missing).toEqual([]);
  });

  it('lists a dependency that is not installed, also when it is a peer too', async () => {
    const found = await find(
      { dependencies: { a: '1', gone: '1' } },
      { 'node_modules/a': pkg('a', '1.0.0', { dependencies: { away: '1' }, peerDependencies: { away: '1' } }) }
    );
    expect(found.missing).toEqual([
      { name: 'away', neededBy: ['a'] },
      { name: 'gone', neededBy: [] }
    ]);
  });

  it('gives an alias the name of the real package', async () => {
    const found = await find({ dependencies: { alias: 'npm:real@1' } }, { 'node_modules/alias': pkg('real', '1.0.0') });
    expect(found.packages).toEqual([expect.objectContaining({ name: 'real', folder: 'node_modules/alias' })]);
  });

  it('reads the folders of pnpm, where a package finds only what it needs', async () => {
    const store = 'node_modules/.pnpm';
    const found = await find(
      { dependencies: { a: '1' } },
      {
        [`${store}/a@1.0.0/node_modules/a`]: pkg('a', '1.0.0', { dependencies: { '@x/b': '1' } }),
        [`${store}/@x+b@1.0.0/node_modules/@x/b`]: pkg('@x/b', '1.0.0', { dependencies: { a: '1' } }),
        [`${store}/@x+b@2.0.0/node_modules/@x/b`]: pkg('@x/b', '2.0.0')
      },
      {
        'node_modules/a': `${store}/a@1.0.0/node_modules/a`,
        [`${store}/a@1.0.0/node_modules/@x/b`]: `${store}/@x+b@1.0.0/node_modules/@x/b`,
        [`${store}/@x+b@1.0.0/node_modules/a`]: `${store}/a@1.0.0/node_modules/a`
      }
    );
    expect(names(found)).toEqual(['@x/b@1.0.0', 'a@1.0.0']);
  });

  it.each(['bundleDependencies', 'bundledDependencies'])('finds a package that is named only in %s', async (field) => {
    const found = await find(
      { dependencies: { a: '1' } },
      {
        'node_modules/a': pkg('a', '1.0.0', { [field]: ['inside', 'not-there', 5] }),
        'node_modules/a/node_modules/inside': pkg('inside', '1.0.0', { license: 'GPL-3.0-only' })
      }
    );
    expect(names(found)).toEqual(['a@1.0.0', 'inside@1.0.0']);
    expect(found.packages[1]!.neededBy).toEqual(['a']);
    expect(found.missing).toEqual([]);
  });

  it('accepts bundleDependencies: true, which means all dependencies', async () => {
    const found = await find(
      { dependencies: { a: '1' } },
      {
        'node_modules/a': pkg('a', '1.0.0', { bundleDependencies: true, dependencies: { b: '1' } }),
        'node_modules/a/node_modules/b': pkg('b', '1.0.0')
      }
    );
    expect(names(found)).toEqual(['a@1.0.0', 'b@1.0.0']);
  });

  it('finds a package that is inside an installed one and named nowhere', async () => {
    const found = await find(
      { dependencies: { a: '1' } },
      {
        'node_modules/a': pkg('a', '1.0.0'),
        'node_modules/a/node_modules/ghost': pkg('ghost', '1.0.0', { dependencies: { c: '1' } }),
        'node_modules/a/node_modules/@x/ghost': pkg('@x/ghost', '1.0.0'),
        // parts of a library, and not packages
        'node_modules/a/node_modules/part': { type: 'module' },
        'node_modules/a/node_modules/.cache': pkg('cache', '1.0.0'),
        'node_modules/c': pkg('c', '1.0.0')
      }
    );
    expect(names(found)).toEqual(['@x/ghost@1.0.0', 'a@1.0.0', 'c@1.0.0', 'ghost@1.0.0']);
  });

  it('shows the way through the package that names a need, and not the one that holds it', async () => {
    const found = await find(
      { dependencies: { a: '1' } },
      {
        'node_modules/a': pkg('a', '1.0.0', { dependencies: { b: '1' } }),
        // npm puts both there when the root has other versions
        'node_modules/a/node_modules/b': pkg('b', '1.0.0', { dependencies: { c: '1' } }),
        'node_modules/a/node_modules/c': pkg('c', '1.0.0'),
        'node_modules/a/node_modules/ghost': pkg('ghost', '1.0.0', { dependencies: { d: '1' } }),
        'node_modules/d': pkg('d', '1.0.0')
      }
    );
    expect(Object.fromEntries(found.packages.map(({ name, neededBy }) => [name, neededBy.join(' > ')]))).toEqual({
      a: '',
      b: 'a',
      c: 'a > b',
      d: 'a > ghost',
      ghost: 'a'
    });
  });

  it('does not follow a name out of node_modules', async () => {
    const found = await find(
      { dependencies: { a: '1', '../outside': '1' } },
      {
        'node_modules/a': pkg('a', '1.0.0', { bundleDependencies: ['../../../outside', '..', '@x/../../../../outside'] }),
        outside: pkg('outside', '1.0.0')
      }
    );
    expect(names(found)).toEqual(['a@1.0.0']);
    expect(found.missing).toEqual([{ name: '../outside', neededBy: [] }]);
  });

  it('accepts a file where a folder is expected', async () => {
    for (const file of ['node_modules/a/node_modules', 'node_modules/a/node_modules/@x']) {
      const files = { 'package.json': '{"dependencies":{"a":"1"}}', 'node_modules/a/package.json': JSON.stringify(pkg('a', '1.0.0')), [file]: '' };
      await withFakeHeft(new LicenseCheckerPlugin(), {}, files, async ({ root }) => expect(names(findPackages(root))).toEqual(['a@1.0.0']));
    }
  });

  it('leaves out the development packages of a linked folder', async () => {
    const found = await find(
      { dependencies: { shared: 'file:shared' } },
      { shared: pkg('shared', '1.0.0', { devDependencies: { dev: '1' } }), 'shared/node_modules/dev': pkg('dev', '1.0.0') },
      { 'node_modules/shared': 'shared' }
    );
    expect(names(found)).toEqual(['shared@1.0.0']);
  });

  it('lists a peer that is needed and not installed, and no optional one', async () => {
    const found = await find(
      { dependencies: { a: '1' } },
      {
        'node_modules/a': pkg('a', '1.0.0', {
          peerDependencies: { react: '*', encoding: '*' },
          peerDependenciesMeta: { encoding: { optional: true } }
        })
      }
    );
    expect(found.missing).toEqual([]);
    expect(found.missingPeers).toEqual([{ name: 'react', neededBy: ['a'] }]);
  });

  it.each([
    ['a dependency', 'node_modules/a'],
    ['a package that nothing names', 'node_modules/a/node_modules/stray']
  ])('lists a broken package.json of %s, without the full path', async (_, folder) => {
    const files = { 'node_modules/a/package.json': JSON.stringify(pkg('a', '1.0.0')), [`${folder}/package.json`]: '{' };
    await withFakeHeft(new LicenseCheckerPlugin(), {}, { ...files, 'package.json': '{"dependencies":{"a":"1"}}' }, async ({ root }) => {
      const { missing } = findPackages(root);
      expect(missing).toEqual([expect.objectContaining({ name: path.basename(folder), problem: expect.stringContaining(`${folder}/package.json`) })]);
      expect(JSON.stringify(missing)).not.toContain(path.basename(root));
    });
  });
});
