import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import ts from 'typescript';
import { findTargets, isInstalled, readAliases, type IAliases } from './aliases.js';

let root: string;
beforeEach(() => void (root = mkdtempSync(path.join(tmpdir(), 'aliases-'))));
afterEach(() => rmSync(root, { recursive: true }));

function write(files: Record<string, string | object>): void {
  for (const [file, content] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    writeFileSync(path.join(root, file), typeof content === 'string' ? content : JSON.stringify(content));
  }
}

/** As in the rig of SPFx, which every SPFx project extends. */
const RIG = {
  compilerOptions: { rootDir: '../src', outDir: '../lib', rootDirs: ['../src', '../temp/sass-ts', '../temp/static-asset-ts'] }
};

function read(compilerOptions: object, files: Record<string, string> = {}, tsconfig?: string): IAliases {
  write({
    'rig/base.json': RIG,
    'tsconfig.json': { extends: './rig/base.json', compilerOptions },
    'src/store/Store.ts': '',
    'src/settings.ts': '',
    ...files
  });
  return readAliases(ts, root, { tsconfig });
}

/** What an import can mean, relative to the project. */
function find({ aliases, outDir }: IAliases, request: string): string[] {
  return findTargets(aliases, request, outDir).map((file) => path.relative(root, file).replaceAll('\\', '/'));
}

describe('readAliases', () => {
  it('points to the output, with paths that start at baseUrl', () => {
    const aliases = read({ baseUrl: './src', paths: { '@Store/*': ['./store/*'], '@settings': ['settings.ts'] } });
    expect(aliases.outDir).toBe(path.join(root, 'lib'));
    expect(find(aliases, '@Store/deep/Store')).toEqual(['lib/store/deep/Store']);
    expect(find(aliases, '@settings')).toEqual(['lib/settings.js']);
  });

  it('points to the output, with paths that start at the tsconfig.json', () => {
    const aliases = read({ paths: { '@Store/*': ['./src/store/*'], '@settings': ['./src/settings'] } });
    expect(find(aliases, '@Store/Store')).toEqual(['lib/store/Store']);
    expect(find(aliases, '@settings')).toEqual(['lib/settings']);
  });

  it('reads paths from a file that the tsconfig.json extends, which start at that file', () => {
    write({ 'shared/paths.json': { compilerOptions: { paths: { '@Store/*': ['../src/store/*'] } } } });
    write({ 'tsconfig.json': { extends: './shared/paths.json' }, 'src/store/Store.ts': '' });
    expect(find(readAliases(ts, root, {}), '@Store/Store')).toEqual(['lib/store/Store']);
  });

  it('replaces the paths of the file that it extends, as TypeScript does', () => {
    write({ 'shared.json': { compilerOptions: { paths: { '@Old/*': ['./gone/*'] } } } });
    write({ 'tsconfig.json': { extends: './shared.json', compilerOptions: { paths: { '@Store/*': ['./src/store/*'] } } } });
    write({ 'src/store/Store.ts': '' });
    expect(readAliases(ts, root, {}).aliases.map(({ name }) => name)).toEqual(['@Store/*']);
  });

  it('reads a tsconfig.json with comments', () => {
    write({ 'tsconfig.json': '{ // a comment\n "compilerOptions": { "paths": { "@Store/*": ["./src/store/*"], } } }', 'src/store/Store.ts': '' });
    expect(readAliases(ts, root, {}).aliases).toHaveLength(1);
  });

  it('uses another output folder when the tsconfig.json has one', () => {
    expect(find(read({ outDir: './out', paths: { '@Store/*': ['./src/store/*'] } }), '@Store/Store')).toEqual(['out/store/Store']);
  });

  it('points to the output for the folders with generated types', () => {
    const paths = { '@Styles/*': ['./src/styles/*', './temp/sass-ts/styles/*'] };
    expect(find(read({ paths }, { 'src/styles/a.scss': '' }), '@Styles/a.scss')).toEqual(['lib/styles/a.scss', 'lib/styles/a.scss']);
  });

  it('keeps a path outside the source', () => {
    const aliases = read({ paths: { shared: ['./node_modules/shared/es'] } }, { 'node_modules/shared/es/index.js': '' });
    expect(find(aliases, 'shared')).toEqual(['node_modules/shared/es']);
  });

  it('has no aliases without paths', () => {
    expect(read({}).aliases).toEqual([]);
    expect(read({ paths: {} }).aliases).toEqual([]);
  });

  it('fails and names each alias with a folder or file that does not exist', () => {
    const paths = { '@Store/*': ['./store/*'], '@Gone/*': ['./gone/*'], '@none': ['./none', './nothing.ts'] };
    expect(() => read({ baseUrl: './src', paths })).toThrow(
      '2 aliases in "paths" of tsconfig.json point to a folder or file that does not exist: "@Gone/*" (./gone/*), "@none" (./none, ./nothing.ts). Correct the path, which starts at src, or remove the alias.'
    );
  });

  it('says where a path starts without baseUrl', () => {
    expect(() => read({ paths: { '@Gone/*': ['./src/gone/*'] } })).toThrow(
      'An alias in "paths" of tsconfig.json points to a folder or file that does not exist: "@Gone/*" (./src/gone/*). Correct the path, which starts at the project folder, or remove the alias.'
    );
  });

  it('skips a target that does not exist when another one does', () => {
    const aliases = read({ paths: { '@Store/*': ['./src/gone/*', './src/store/*'] } });
    expect(aliases.skipped).toEqual(['./src/gone/* of "@Store/*"']);
    expect(find(aliases, '@Store/Store')).toEqual(['lib/store/Store']);
  });

  it('checks the folder before a * in the middle of a name', () => {
    expect(read({ paths: { '@page-*': ['./src/page-*/index'] } }).aliases).toHaveLength(1);
  });

  it.each([
    ['a * too many', { '@a/*/*': ['./src/*'] }, '"@a/*/*" in "paths" of tsconfig.json has more than one *'],
    ['a * too many in a path', { '@a/*': ['./src/*/*'] }, '"./src/*/*" in "paths"'],
    ['no paths', { '@a/*': [] }, 'The alias "@a/*" in tsconfig.json must have a list'],
    ['text in place of a list', { '@a/*': './src/*' }, 'The alias "@a/*" in tsconfig.json must have a list']
  ])('fails for an alias with %s', (_what, paths, message) => {
    expect(() => read({ paths })).toThrow(message);
  });

  it('fails and names the option when the file does not exist', () => {
    expect(() => read({}, {}, 'gone.json')).toThrow('The "tsconfig" option of heft-path-aliases-plugin is "gone.json", and that file does not exist.');
  });

  it('fails when the file, or one that it extends, cannot be read', () => {
    write({ 'broken.json': '{ "compilerOptions": ', 'orphan.json': { extends: './gone.json' } });
    expect(() => readAliases(ts, root, { tsconfig: 'broken.json' })).toThrow(/cannot read broken\.json: .+/);
    expect(() => readAliases(ts, root, { tsconfig: 'orphan.json' })).toThrow(/cannot read orphan\.json: .*gone\.json/);
  });
});

describe('findTargets', () => {
  // The same cases run through TypeScript, so that both agree.
  const paths = {
    '*': ['./src/any/*'],
    '@a/*': ['./src/a/*'],
    '@a/b/*': ['./src/ab/*'],
    '@a/exact': ['./src/exact.ts'],
    'x-*-y': ['./src/x/*'],
    '#hash/*': ['./src/hash/*'],
    '~/*': ['./src/home/*'],
    'two/*': ['./src/first/*', './src/second/*']
  };
  const files = ['any/foo', 'a/foo', 'ab/foo', 'exact', 'x/mid', 'hash/foo', 'home/foo', 'second/foo', 'first/other'];

  it.each(['foo', '@a/foo', '@a/b/foo', '@a/exact', 'x-mid-y', '#hash/foo', '~/foo', 'two/foo'])('agrees with TypeScript on %s', (request) => {
    const aliases = read({ paths }, Object.fromEntries(files.map((file) => [`src/${file}.ts`, 'export {}'])));
    const options = { paths, pathsBasePath: root, moduleResolution: ts.ModuleResolutionKind.Node10 };
    const { resolvedModule } = ts.resolveModuleName(request, path.join(root, 'src/main.ts'), options, ts.sys);
    const expected = path.relative(path.join(root, 'src'), resolvedModule!.resolvedFileName).replace(/\.ts$/, '');
    const existing = find(aliases, request).map((file) => file.replace(/^lib\//, '').replace(/\.js$/, '')).filter((file) => files.includes(file));
    expect(existing[0]).toBe(expected.replaceAll('\\', '/'));
  });

  it('keeps a $ in a name', () => {
    expect(find(read({ paths: { '@Store/*': ['./src/store/*'] } }), '@Store/$&')).toEqual(['lib/store/$&']);
  });

  it.each([['m.mts', 'm.mjs'], ['c.cts', 'c.cjs'], ['x.tsx', 'x.js']])('finds the output of %s', (source, output) => {
    expect(find(read({ paths: { one: [`./src/${source}`] } }, { [`src/${source}`]: '' }), 'one')).toEqual([`lib/${output}`]);
  });

  it('leaves relative imports alone', () => {
    const aliases = read({ paths }, Object.fromEntries(files.map((file) => [`src/${file}.ts`, ''])));
    for (const request of ['./foo', '../foo', '.', '..']) expect(find(aliases, request)).toEqual([]);
  });

  it('has no file for types only', () => {
    const aliases = read({ paths: { legacy: ['./src/legacy.d.ts'] } }, { 'src/legacy.d.ts': '' });
    expect(find(aliases, 'legacy')).toEqual([]);
  });

  it('matches nothing when no alias does', () => {
    expect(find(read({ paths: { '@Store/*': ['./src/store/*'] } }), '@Store')).toEqual([]);
  });
});

describe('isInstalled', () => {
  it('knows installed packages, also when they are linked from outside the project', () => {
    write({ 'project/lib/main.js': '', 'project/node_modules/one/index.js': '', 'shared/index.js': '' });
    const project = path.join(root, 'project');
    symlinkSync(path.join(root, 'shared'), path.join(project, 'node_modules/shared'), 'junction');
    expect(isInstalled(project, path.join(project, 'lib'), path.join(project, 'lib'))).toBe(false);
    expect(isInstalled(project, path.join(project, 'node_modules/one'), path.join(project, 'lib'))).toBe(true);
    expect(isInstalled(project, path.join(project, 'node_modules/shared'), path.join(project, 'lib'))).toBe(true);
    expect(isInstalled(project, path.join(root, 'shared'), path.join(project, 'lib'))).toBe(true);
  });

  it('knows the output when that folder is a symlink to another place', () => {
    write({ 'project/src/main.ts': '', 'output/store/Store.js': '' });
    const project = path.join(root, 'project');
    symlinkSync(path.join(root, 'output'), path.join(project, 'lib'), 'junction');
    expect(isInstalled(project, path.join(root, 'output/store'), path.join(project, 'lib'))).toBe(false);
    expect(isInstalled(project, path.join(project, 'lib/store'), path.join(project, 'lib'))).toBe(false);
  });

  it('knows the code of a project that is opened through a symlink', () => {
    write({ 'real/lib/main.js': '' });
    symlinkSync(path.join(root, 'real'), path.join(root, 'link'), 'junction');
    for (const [project, folder] of [['link', 'real/lib'], ['real', 'link/lib'], ['link', 'link/lib']] as const) {
      expect(isInstalled(path.join(root, project), path.join(root, folder), path.join(root, project, 'lib'))).toBe(false);
    }
  });
});
