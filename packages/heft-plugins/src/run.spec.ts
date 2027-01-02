import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parse } from 'jsonc-parser';
import { run, type Environment } from './run.js';

const STYLELINT = '@andrewconnell/heft-stylelint-plugin';
const SPFX = { name: 'project', devDependencies: { '@microsoft/spfx-web-build-rig': '1.24.0' } };
const COMMENTED = '{\n  // ours\n  "phasesByName": {\n    "build": {}\n  }\n}\n';

interface Project {
  dir: string;
  output: string[];
  errors: string[];
  installed: string[][];
  questions: string[];
  env: Environment;
  heftJson(): string | undefined;
  run(...args: string[]): Promise<number>;
}

let dir: string;

/** A project folder on disk. `answer` is what the person says, or `undefined` when nobody is there. */
function project(files: Record<string, string>, answer?: boolean, installStatus = 0): Project {
  for (const [file, text] of Object.entries(files)) {
    mkdirSync(join(dir, file, '..'), { recursive: true });
    writeFileSync(join(dir, file), text);
  }
  const result: Project = {
    dir,
    output: [],
    errors: [],
    installed: [],
    questions: [],
    env: {
      cwd: dir,
      log: (text) => void result.output.push(text),
      error: (text) => void result.errors.push(text),
      confirm:
        answer === undefined
          ? undefined
          : async (question) => {
              result.questions.push(question);
              return answer;
            },
      // stands in for npm, and does what it does to package.json
      install: (packages, cwd) => {
        result.installed.push(packages);
        if (installStatus === 0) {
          const pkg = JSON.parse(readFileSync(join(cwd, 'package.json'), 'utf8')) as { devDependencies: Record<string, string> };
          for (const name of packages) pkg.devDependencies[name] = '^1.0.0';
          writeFileSync(join(cwd, 'package.json'), JSON.stringify(pkg, null, 2));
        }
        return installStatus;
      },
    },
    heftJson: () => (existsSync(join(dir, 'config/heft.json')) ? readFileSync(join(dir, 'config/heft.json'), 'utf8') : undefined),
    run: (...args) => run(args, result.env),
  };
  return result;
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'heft-plugins-'));
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe('add', () => {
  it('installs the plugin and creates config/heft.json in a new SPFx project', async () => {
    const spfx = project({ 'package.json': JSON.stringify(SPFX) });
    expect(await spfx.run('add', 'stylelint', '--yes')).toBe(0);
    expect(spfx.installed).toEqual([[STYLELINT]]);
    expect(JSON.parse(spfx.heftJson()!)).toMatchObject({
      extends: '@microsoft/spfx-web-build-rig/profiles/default/config/heft.json',
      phasesByName: { build: { tasksByName: { stylelint: { taskPlugin: { pluginPackage: STYLELINT } } } } },
    });
    const output = spfx.output.join('\n');
    expect(output).toContain(`npm install --save-dev ${STYLELINT}`);
    expect(output).toContain('This creates config/heft.json:');
    expect(output).toContain(`+         "stylelint": {`);
    expect(output).toContain(`Added ${STYLELINT} to config/heft.json.`);
    expect(output).toContain('https://heftplugins.andrewconnell.com/plugins/stylelint/');
    expect(spfx.errors).toEqual([]);
    expect(spfx.questions).toEqual([]);
  });

  it('adds to a file that exists, and keeps its comments', async () => {
    const spfx = project({ 'package.json': JSON.stringify(SPFX), 'config/heft.json': COMMENTED });
    expect(await spfx.run('add', 'stylelint', '-y')).toBe(0);
    expect(spfx.heftJson()).toContain('  // ours\n');
    expect(parse(spfx.heftJson()!)).toEqual({ phasesByName: { build: { tasksByName: { stylelint: { taskPlugin: { pluginPackage: STYLELINT } } } } } });
    expect(spfx.output.join('\n')).toContain('This changes config/heft.json:');
  });

  it('shows the change, asks, and makes it after a yes', async () => {
    const spfx = project({ 'package.json': JSON.stringify(SPFX), 'config/heft.json': COMMENTED }, true);
    expect(await spfx.run('add', 'stylelint')).toBe(0);
    expect(spfx.questions).toEqual(['Make this change? (y/N) ']);
    expect(spfx.output.join('\n')).toMatch(/\+ +"stylelint": \{[\s\S]*Added/);
    expect(spfx.installed).toEqual([[STYLELINT]]);
    expect(spfx.heftJson()).toContain(STYLELINT);
  });

  it('changes nothing after a no', async () => {
    const spfx = project({ 'package.json': JSON.stringify(SPFX), 'config/heft.json': COMMENTED }, false);
    expect(await spfx.run('add', 'stylelint')).toBe(0);
    expect(spfx.questions).toHaveLength(1);
    expect(spfx.installed).toEqual([]);
    expect(spfx.heftJson()).toBe(COMMENTED);
    expect(spfx.output.at(-1)).toBe('Nothing was changed.');
  });

  it('fails without --yes when nobody can answer, and changes nothing', async () => {
    const spfx = project({ 'package.json': JSON.stringify(SPFX) });
    expect(await spfx.run('add', 'stylelint')).toBe(1);
    expect(spfx.errors).toEqual([expect.stringMatching(/Run the command again with --yes/)]);
    expect(spfx.installed).toEqual([]);
    expect(spfx.heftJson()).toBeUndefined();
  });

  it('does nothing the second time', async () => {
    const spfx = project({ 'package.json': JSON.stringify(SPFX), 'config/heft.json': COMMENTED });
    await spfx.run('add', 'stylelint', '--yes');
    const [first, installs] = [spfx.heftJson(), spfx.installed.length];
    spfx.output.length = 0;
    expect(await spfx.run('add', 'stylelint')).toBe(0);
    expect(spfx.output).toEqual([`${STYLELINT} is already in package.json and in config/heft.json. Nothing to do.`]);
    expect(spfx.heftJson()).toBe(first);
    expect(spfx.installed).toHaveLength(installs);
  });

  it('only edits the file when the package is already installed, with any package manager', async () => {
    const pkg = { ...SPFX, dependencies: { [STYLELINT]: '0.1.1' } };
    const spfx = project({ 'package.json': JSON.stringify(pkg) });
    expect(await spfx.run('add', 'stylelint', '--yes')).toBe(0);
    expect(spfx.installed).toEqual([]);
    expect(spfx.output.join('\n')).not.toContain('npm install');
    expect(spfx.heftJson()).toContain(STYLELINT);
  });

  it('only installs when the file already loads the plugin', async () => {
    const spfx = project({ 'package.json': JSON.stringify(SPFX) });
    await spfx.run('add', 'stylelint', '--yes');
    writeFileSync(join(dir, 'package.json'), JSON.stringify(SPFX));
    const before = spfx.heftJson();
    spfx.output.length = 0;
    expect(await spfx.run('add', 'stylelint', '--yes')).toBe(0);
    expect(spfx.installed).toHaveLength(2);
    expect(spfx.output.join('\n')).not.toContain('config/heft.json:');
    expect(spfx.output).toContain(`Added ${STYLELINT}.`);
    expect(spfx.heftJson()).toBe(before);
  });

  it('installs both packages of a plugin that needs another one', async () => {
    const spfx = project({ 'package.json': JSON.stringify(SPFX) });
    expect(await spfx.run('add', 'source-map-upload', '--yes')).toBe(0);
    expect(spfx.installed).toEqual([['@andrewconnell/heft-source-maps-plugin', '@andrewconnell/heft-source-map-upload-plugin']]);
  });

  it('takes the name of the package too', async () => {
    const spfx = project({ 'package.json': JSON.stringify(SPFX) });
    expect(await spfx.run('add', STYLELINT, '--yes')).toBe(0);
    expect(spfx.installed).toEqual([[STYLELINT]]);
  });

  it('fails when config/heft.json cannot be read, names the file, and changes nothing', async () => {
    const broken = '{\n  "phasesByName": {\n';
    const spfx = project({ 'package.json': JSON.stringify(SPFX), 'config/heft.json': broken }, true);
    expect(await spfx.run('add', 'stylelint', '--yes')).toBe(1);
    expect(spfx.errors).toEqual([
      expect.stringMatching(/^config\/heft\.json cannot be read: .+ at line 3, column 1\. Fix the JSON there, or delete the file/),
    ]);
    expect(spfx.installed).toEqual([]);
    expect(spfx.heftJson()).toBe(broken);
    expect(spfx.output).toEqual([]);
  });

  it('fails when config/heft.json is not a file', async () => {
    const spfx = project({ 'package.json': JSON.stringify(SPFX) });
    mkdirSync(join(dir, 'config/heft.json'), { recursive: true });
    expect(await spfx.run('add', 'stylelint', '--yes')).toBe(1);
    expect(spfx.errors[0]).toMatch(/^config\/heft\.json cannot be read: EISDIR.* Check that it is a file that you may read/);
  });

  // root reads every file
  const unreadable = process.platform === 'win32' || process.getuid?.() === 0 ? it.skip : it;
  unreadable('fails when config/heft.json may not be read', async () => {
    const spfx = project({ 'package.json': JSON.stringify(SPFX), 'config/heft.json': COMMENTED });
    chmodSync(join(dir, 'config/heft.json'), 0o000);
    expect(await spfx.run('add', 'stylelint', '--yes')).toBe(1);
    expect(spfx.errors[0]).toMatch(/^config\/heft\.json cannot be read: EACCES/);
    expect(spfx.installed).toEqual([]);
  });

  it('leaves config/heft.json alone when npm fails', async () => {
    const spfx = project({ 'package.json': JSON.stringify(SPFX), 'config/heft.json': COMMENTED }, undefined, 1);
    expect(await spfx.run('add', 'stylelint', '--yes')).toBe(1);
    expect(spfx.errors[0]).toMatch(new RegExp(`^npm could not install ${STYLELINT} \\(exit code 1\\), so config/heft\\.json was not changed`));
    expect(spfx.heftJson()).toBe(COMMENTED);
  });

  it('fails outside a project', async () => {
    const empty = project({});
    expect(await empty.run('add', 'stylelint', '--yes')).toBe(1);
    expect(empty.errors[0]).toMatch(/^There is no package\.json in .+\. Run the command in the folder of the SPFx project\.$/);
  });

  it('fails when package.json is not JSON', async () => {
    const spfx = project({ 'package.json': '{' });
    expect(await spfx.run('add', 'stylelint', '--yes')).toBe(1);
    expect(spfx.errors[0]).toMatch(/^package\.json cannot be read: /);
  });

  it('does not create config/heft.json in a project that builds with gulp', async () => {
    const gulp = project({ 'package.json': JSON.stringify({ devDependencies: { gulp: '4.0.2' } }) });
    expect(await gulp.run('add', 'stylelint', '--yes')).toBe(1);
    expect(gulp.errors[0]).toMatch(/^package\.json does not list @microsoft\/spfx-web-build-rig/);
    expect(gulp.installed).toEqual([]);
    expect(gulp.heftJson()).toBeUndefined();
  });

  it('adds to the config/heft.json of a project with its own Heft setup', async () => {
    const own = project({ 'package.json': JSON.stringify({ devDependencies: {} }), 'config/heft.json': '{}\n' });
    expect(await own.run('add', 'stylelint', '--yes')).toBe(0);
    expect(parse(own.heftJson()!)).toEqual({ phasesByName: { build: { tasksByName: { stylelint: { taskPlugin: { pluginPackage: STYLELINT } } } } } });
  });
});

describe('the command line', () => {
  it('names a plugin that does not exist, and lists the ones that do', async () => {
    const spfx = project({ 'package.json': JSON.stringify(SPFX) });
    expect(await spfx.run('add', 'nope', '--yes')).toBe(1);
    expect(spfx.errors[0]).toMatch(/^There is no plugin "nope"\. Use one of: api-contract, .*stylelint/);
  });

  it.each([
    [[], /^The command is missing\. Use "add"\./],
    [['remove', 'stylelint'], /^"remove" is not a command\. Use "add"\./],
    [['add'], /^"add" needs the name of a plugin\./],
    [['add', 'stylelint', 'eslint'], /^"add" takes one plugin, and got 2\./],
    [['add', 'stylelint', '--force'], /^Unknown option '--force'\.\n\nUsage: /],
  ])('fails for %j', async (args, message) => {
    const spfx = project({ 'package.json': JSON.stringify(SPFX) });
    expect(await spfx.run(...args)).toBe(1);
    expect(spfx.errors[0]).toMatch(message);
    expect(spfx.installed).toEqual([]);
    expect(spfx.heftJson()).toBeUndefined();
  });

  it('shows how to use it', async () => {
    const spfx = project({});
    expect(await spfx.run('--help')).toBe(0);
    expect(spfx.output[0]).toMatch(/^Usage: npx @andrewconnell\/heft-plugins add <plugin> \[--yes\]/);
    expect(spfx.output[0]).toContain('Plugins: api-contract, ');
  });
});
