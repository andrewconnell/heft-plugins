import { spawnSync } from 'node:child_process';
import { constants, cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import { basename, join } from 'node:path';
import { packPackage } from './pack.mts';
import { publishedPackages } from './plugin-rules.mts';

// Builds each package's test project the way a user would: a real SPFx
// project that installs the packed package with npm. Build the packages
// first, then run:
//
//   node scripts/test-project.mts [package folder name...] [--spfx 1.24]
//
// How to write a test project: test-projects/README.md

const NEWEST = '1.24';
const TIMEOUT = 5 * 60 * 1000;

export interface TestCase {
  name: string;
  /** A folder in the test project to copy over the SPFx project. */
  files?: string;
  /** Arguments for `heft`. */
  command: string[];
  env?: Record<string, string>;
  expect: {
    build: 'passes' | 'fails';
    /** Regular expressions that the build's output must match. */
    output?: string[];
    noOutput?: string[];
    /** Files that must exist after the build. */
    files?: string[];
    noFiles?: string[];
    /** Regular expressions that a file must match, by its path. */
    contents?: Record<string, string[]>;
    noContents?: Record<string, string[]>;
  };
}

const CASE_FIELDS = ['name', 'files', 'command', 'env', 'expect'];
const EXPECT_FIELDS = ['build', 'output', 'noOutput', 'files', 'noFiles', 'contents', 'noContents'];

/** What npm installs, which a case can replace only for itself. */
const INSTALLED = ['package.json', 'package-lock.json'];

function isTextList(value: unknown): boolean {
  return Array.isArray(value) && value.every((item) => typeof item === 'string' && item !== '');
}

/** Reads and checks `cases.json` in a plugin's test project. */
export function readCases(dir: string): TestCase[] {
  const { cases, install, ...unknown } = JSON.parse(readFileSync(join(dir, 'cases.json'), 'utf8')) as {
    cases: TestCase[];
    install?: unknown;
  };
  const [field] = Object.keys(unknown);
  if (field !== undefined) throw new Error(`cases.json has an unknown field: ${field}`);
  for (const file of INSTALLED) {
    // The project is installed by then, so npm would never read it.
    if (existsSync(join(dir, 'project', file))) throw new Error(`project/${file} is not supported. Put it in one case's folder`);
  }
  for (const item of cases) {
    const unknown = [
      ...Object.keys(item).filter((key) => !CASE_FIELDS.includes(key)),
      ...Object.keys(item.expect).filter((key) => !EXPECT_FIELDS.includes(key)),
    ];
    if (unknown.length > 0) throw new Error(`${item.name}: unknown field ${unknown.join(', ')}`);
    if (item.expect.build !== 'passes' && item.expect.build !== 'fails') {
      throw new Error(`${item.name}: expect.build must be "passes" or "fails"`);
    }
    if (!isTextList(item.command) || item.command.length === 0) throw new Error(`${item.name}: command must be a list of text`);
    for (const field of ['output', 'noOutput', 'files', 'noFiles'] as const) {
      const value = item.expect[field];
      if (value !== undefined && !isTextList(value)) throw new Error(`${item.name}: expect.${field} must be a list of text`);
    }
    for (const field of ['contents', 'noContents'] as const) {
      const value: unknown = item.expect[field] ?? {};
      if (typeof value !== 'object' || Array.isArray(value) || !Object.values(value!).every(isTextList)) {
        throw new Error(`${item.name}: expect.${field} must be an object with a list of text for each file`);
      }
    }
    if (item.files && !existsSync(join(dir, item.files))) {
      throw new Error(`${item.name}: there is no folder ${item.files}`);
    }
    // Otherwise a typo in the project would count as the plugin's failure.
    if (item.expect.build === 'fails' && !item.expect.output?.length) {
      throw new Error(`${item.name}: a case that fails must name the message in expect.output`);
    }
    // Otherwise a plugin that Heft never loaded would pass.
    const contents = Object.values(item.expect.contents ?? {}).flat();
    if (item.expect.build === 'passes' && ![item.expect.output, item.expect.files, contents].some((list) => list?.length)) {
      throw new Error(`${item.name}: a case that passes must name what the plugin did, in expect.output, expect.files or expect.contents`);
    }
  }
  if (!cases.some((item) => item.expect.build === 'passes')) throw new Error('cases.json needs a case that passes');
  if (!cases.some((item) => item.expect.build === 'fails')) throw new Error('cases.json needs a case that fails');
  return cases;
}

/**
 * The packages that a test project needs next to the tested one, as npm
 * package specs. `install` in `cases.json` lists them for each SPFx version,
 * because SPFx versions bring different versions of React.
 */
export function readInstall(dir: string, spfx: string): string[] {
  const { install } = JSON.parse(readFileSync(join(dir, 'cases.json'), 'utf8')) as { install?: Record<string, unknown> };
  if (install === undefined) return [];
  const packages = install?.[spfx];
  if (!isTextList(packages)) throw new Error(`install must have a list of packages for SPFx ${spfx}`);
  return packages as string[];
}

/** Returns one message for each expectation that a build did not meet. */
export function checkResult(
  { expect }: TestCase,
  result: { status: number | null; output: string },
  project: string
): string[] {
  const problems: string[] = [];
  const output = result.output.replace(/\u001b\[[0-9;]*m/g, '');
  if (result.status === null) problems.push('the build did not finish');
  else if (expect.build === 'passes' && result.status !== 0) {
    problems.push(`the build should pass, and it exited with ${result.status}`);
  } else if (expect.build === 'fails' && result.status === 0) {
    problems.push('the build should fail, and it passed');
  }
  for (const pattern of expect.output ?? []) {
    if (!new RegExp(pattern, 'm').test(output)) problems.push(`the output should match /${pattern}/`);
  }
  for (const pattern of expect.noOutput ?? []) {
    if (new RegExp(pattern, 'm').test(output)) problems.push(`the output should not match /${pattern}/`);
  }
  for (const file of expect.files ?? []) {
    if (!existsSync(join(project, file))) problems.push(`the build should write ${file}`);
  }
  for (const file of expect.noFiles ?? []) {
    if (existsSync(join(project, file))) problems.push(`the build should not write ${file}`);
  }
  for (const field of ['contents', 'noContents'] as const) {
    for (const [file, patterns] of Object.entries(expect[field] ?? {})) {
      const path = join(project, file);
      if (!existsSync(path)) {
        problems.push(`the build should write ${file}`);
        continue;
      }
      const text = readFileSync(path, 'utf8');
      for (const pattern of patterns) {
        const should = field === 'contents';
        if (new RegExp(pattern, 'm').test(text) !== should) {
          problems.push(`${file} should ${should ? '' : 'not '}match /${pattern}/`);
        }
      }
    }
  }
  return problems;
}

/** The SPFx versions that have a base project, such as 1.24. */
export function spfxVersions(root: string): string[] {
  const folder = join(root, 'test-projects/_base');
  if (!existsSync(folder)) return [];
  return readdirSync(folder)
    .filter((name) => name.startsWith('spfx-'))
    .map((name) => name.slice('spfx-'.length));
}

/** Returns a message when a package has no usable test project. */
export function checkTestProject(root: string, folder: string): string[] {
  const path = `test-projects/${basename(folder)}/cases.json`;
  if (!existsSync(join(root, path))) return [`${folder}: ${path} is missing`];
  try {
    const dir = join(root, 'test-projects', basename(folder));
    readCases(dir);
    for (const spfx of spfxVersions(root)) readInstall(dir, spfx);
    return [];
  } catch (error) {
    return [`${path}: ${(error as Error).message}`];
  }
}

function npm(cwd: string, ...args: string[]): void {
  const result = spawnSync('npm', [...args, '--no-audit', '--no-fund'], { cwd, encoding: 'utf8' });
  if (result.status !== 0) throw new Error(`npm ${args.join(' ')} failed\n${result.stdout}\n${result.stderr}`);
}

/** Copies a folder. File systems that can share the data do so. */
function copy(from: string, to: string): void {
  cpSync(from, to, { recursive: true, verbatimSymlinks: true, mode: constants.COPYFILE_FICLONE });
}

/** Puts a project back to how npm left it, then copies `overlays` over it. */
export function resetProject(project: string, base: string, installed: string, overlays: string[]): void {
  for (const entry of readdirSync(project)) {
    if (entry !== 'node_modules') rmSync(join(project, entry), { recursive: true });
  }
  for (const entry of readdirSync(base)) {
    if (!INSTALLED.includes(entry)) copy(join(base, entry), join(project, entry));
  }
  for (const file of INSTALLED) copy(join(installed, file), join(project, file));
  for (const overlay of overlays) copy(overlay, project);
}

function newest(dir: string): number {
  return Math.max(
    0,
    ...readdirSync(dir, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile() && !entry.name.includes('.spec.'))
      .map((entry) => statSync(join(entry.parentPath, entry.name)).mtimeMs)
  );
}

/** Whether a package changed after its last build. `npm test` does not build. */
export function isStale(dir: string): boolean {
  return !existsSync(join(dir, 'lib')) || newest(join(dir, 'src')) > newest(join(dir, 'lib'));
}

/** The package whose folder has this name, in heft-plugins/ or packages/. */
export function findFolder(folders: string[], name: string): string {
  const folder = folders.find((candidate) => basename(candidate) === name);
  if (!folder) throw new Error(`There is no package "${name}". Use one of ${folders.map((candidate) => basename(candidate)).join(', ')}`);
  return folder;
}

/** Runs every case of one package, and returns the number that failed. */
function testPackage(root: string, work: string, base: string, installed: string, folder: string, spfx: string): number {
  const name = basename(folder);
  const source = join(root, 'test-projects', name);
  const cases = readCases(source);
  const extra = readInstall(source, spfx);
  if (isStale(join(root, folder))) throw new Error(`${name} changed after its last build. Run rush rebuild first`);
  const tarball = packPackage(root, folder, join(work, 'packed'));
  const project = join(work, name);
  rmSync(project, { recursive: true, force: true });
  copy(installed, project);
  npm(project, 'install', '--save-dev', tarball, ...extra);
  const saved = join(work, `${name}-installed`);
  mkdirSync(saved, { recursive: true });
  for (const file of INSTALLED) copy(join(project, file), join(saved, file));

  let failed = 0;
  for (const item of cases) {
    const overlays = [join(source, 'project'), ...(item.files ? [join(source, item.files)] : [])];
    resetProject(project, base, saved, overlays.filter((folder) => existsSync(folder)));

    const result = spawnSync(join(project, 'node_modules/.bin/heft'), item.command, {
      cwd: project,
      encoding: 'utf8',
      env: { ...process.env, ...item.env },
      timeout: TIMEOUT,
      maxBuffer: 64 * 1024 * 1024,
    });
    const output = `${result.stdout}${result.stderr}`;
    const problems = checkResult(item, { status: result.status, output }, project);
    console.log(`${problems.length === 0 ? 'ok  ' : 'FAIL'} ${name}: ${item.name}`);
    if (problems.length > 0) {
      failed += 1;
      for (const problem of problems) console.log(`     ${problem}`);
      console.log(output.replace(/^/gm, '     | '));
    }
  }
  return failed;
}

function main(): void {
  const root = join(import.meta.dirname, '..');
  const args = process.argv.slice(2);
  const packages = publishedPackages(root);

  let spfx = NEWEST;
  const at = args.indexOf('--spfx');
  if (at >= 0) spfx = args.splice(at, 2)[1] ?? '';
  const folders = args.length > 0 ? args.map((name) => findFolder(packages, name)) : packages;
  const base = join(root, 'test-projects/_base', `spfx-${spfx}`);
  if (!existsSync(base)) throw new Error(`There is no base project for SPFx ${spfx}`);

  const work = join(root, 'temp/test-projects', spfx);
  const installed = join(work, '_installed');
  rmSync(work, { recursive: true, force: true });
  mkdirSync(work, { recursive: true });
  copy(base, installed);
  npm(installed, 'ci');

  let failed = 0;
  for (const folder of folders) failed += testPackage(root, work, base, installed, folder, spfx);
  console.log(failed === 0 ? `Every case passed on SPFx ${spfx}, Node.js ${process.version}` : `${failed} failed`);
  process.exitCode = failed === 0 ? 0 : 1;
}

if (import.meta.main) main();
