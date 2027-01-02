import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { ProjectConfigurationFile } from '@rushstack/heft-config-file';
import { RigConfig } from '@rushstack/rig-package';
import { StringBufferTerminalProvider, Terminal } from '@rushstack/terminal';

const ROOT = join(__dirname, '..');
const CONFIG = join(ROOT, 'profiles/default/config');
const MICROSOFT = '@microsoft/spfx-web-build-rig';
const RIG = '@andrewconnell/spfx-rig';

/** The plugins of the rig, and how Heft loads each one. */
const PLUGINS = {
  '@andrewconnell/heft-build-metrics-plugin': 'lifecyclePlugins',
  '@andrewconnell/heft-spfx-doctor-plugin': 'taskPlugins',
  '@andrewconnell/heft-stylelint-plugin': 'taskPlugins',
  '@andrewconnell/heft-version-sync-plugin': 'taskPlugins',
} as const;

/**
 * The config files of Microsoft's rig, in SPFx 1.22 to 1.24. Heft looks in
 * one rig only, so each one needs a file here. `static-asset-typings.json`
 * came with SPFx 1.24, and older versions never ask for it.
 */
const MICROSOFT_FILES = [
  'api-extractor-task.json',
  'heft.json',
  'jest.config.json',
  'rush-project.json',
  'sass.json',
  'static-asset-typings.json',
  'typescript.json',
];

interface Plugin {
  pluginPackage: string;
  pluginName?: string;
  options?: unknown;
}

interface Phase {
  phaseDependencies?: string[];
  tasksByName?: Record<string, { taskPlugin: Plugin; taskDependencies?: string[] }>;
}

interface HeftJson {
  extends?: string;
  heftPlugins?: Plugin[];
  phasesByName: Record<string, Phase>;
}

interface PackageJson {
  files: string[];
  main?: string;
  scripts: Record<string, string>;
  dependencies: Record<string, string>;
  peerDependencies: Record<string, string>;
}

function readJson<T>(path: string): T {
  return JSON.parse(readFileSync(path, 'utf8')) as T;
}

const heft = readJson<HeftJson>(join(CONFIG, 'heft.json'));
const pkg = readJson<PackageJson>(join(ROOT, 'package.json'));
const tasks = Object.values(heft.phasesByName).flatMap((phase) => Object.values(phase.tasksByName ?? {}));
const used = [...(heft.heftPlugins ?? []), ...tasks.map((task) => task.taskPlugin)];

describe('heft.json of the profile', () => {
  it('extends the one of the rig of Microsoft', () => {
    expect(heft.extends).toBe(`${MICROSOFT}/profiles/default/config/heft.json`);
  });

  it('adds the four plugins, and each one once', () => {
    expect(used.map((plugin) => plugin.pluginPackage).sort()).toEqual(Object.keys(PLUGINS));
  });

  it('gives no plugin an option, so that each one runs with its defaults', () => {
    for (const plugin of used) expect(Object.keys(plugin)).toEqual(['pluginPackage']);
  });

  it('adds build metrics for the whole build, and Stylelint and the doctor to the build phase', () => {
    expect(heft.heftPlugins).toEqual([{ pluginPackage: '@andrewconnell/heft-build-metrics-plugin' }]);
    expect(heft.phasesByName.build?.tasksByName).toEqual({
      stylelint: { taskPlugin: { pluginPackage: '@andrewconnell/heft-stylelint-plugin' } },
      'spfx-doctor': { taskPlugin: { pluginPackage: '@andrewconnell/heft-spfx-doctor-plugin' } },
    });
  });

  it('checks the version in a phase before the build and before the package', () => {
    expect(heft.phasesByName['check-version']?.tasksByName).toEqual({
      'version-sync': { taskPlugin: { pluginPackage: '@andrewconnell/heft-version-sync-plugin' } },
    });
    expect(heft.phasesByName.build?.phaseDependencies).toEqual(['check-version']);
    expect(heft.phasesByName['package-solution']?.phaseDependencies).toEqual(['check-version']);
  });

  it('changes no other phase, and no task of Microsoft', () => {
    expect(Object.keys(heft.phasesByName).sort()).toEqual(['build', 'check-version', 'package-solution']);
    expect(heft.phasesByName['package-solution']).toEqual({ phaseDependencies: ['check-version'] });
    expect(Object.keys(heft.phasesByName.build ?? {}).sort()).toEqual(['phaseDependencies', 'tasksByName']);
  });
});

describe('the plugins', () => {
  it.each(Object.entries(PLUGINS))('%s is a dependency, and Heft finds it from the profile as one of its %s', (name, kind) => {
    expect(Object.keys(pkg.dependencies)).toContain(name);
    // Heft looks for a plugin from the folder of the file that names it.
    const folder = dirname(require.resolve(`${name}/package.json`, { paths: [CONFIG] }));
    const manifest = readJson<Record<string, { entryPoint: string }[] | undefined>>(join(folder, 'heft-plugin.json'));
    expect(manifest[kind]).toHaveLength(1);
    expect(existsSync(join(folder, manifest[kind]![0]!.entryPoint))).toBe(true);
    const where = heft.heftPlugins?.some((plugin) => plugin.pluginPackage === name) ? 'lifecyclePlugins' : 'taskPlugins';
    expect(where).toBe(kind);
  });
});

describe('the other files of the profile', () => {
  it('has a file for each config file of the rig of Microsoft', () => {
    expect(readdirSync(CONFIG).sort()).toEqual(MICROSOFT_FILES);
  });

  it.each(MICROSOFT_FILES.filter((file) => file !== 'heft.json'))('%s only extends the file of Microsoft', (file) => {
    expect(readJson(join(CONFIG, file))).toEqual({ extends: `${MICROSOFT}/profiles/default/config/${file}` });
  });
});

describe('package.json', () => {
  it('depends on the four plugins and on nothing else', () => {
    expect(Object.keys(pkg.dependencies).sort()).toEqual(Object.keys(PLUGINS));
  });

  it('takes the rig of Microsoft and Heft from the project', () => {
    expect(Object.keys(pkg.peerDependencies).sort()).toEqual([MICROSOFT, '@rushstack/heft']);
    expect(Object.keys(pkg.dependencies)).not.toContain(MICROSOFT);
  });

  it('gives npm the profiles, and no code', () => {
    expect(pkg.files).toEqual(['profiles/', 'RUNBOOK.md']);
    expect(pkg.main).toBeUndefined();
  });
});

describe('in a project whose rig.json names this rig', () => {
  let project: string;
  const terminal = new Terminal(new StringBufferTerminalProvider());

  /**
   * A stand-in for the rig of Microsoft. Each file says its own name,
   * except heft.json: Heft checks that one, so it has an alias instead.
   */
  function writeMicrosoftRig(): void {
    const folder = join(project, 'node_modules', MICROSOFT);
    mkdirSync(join(folder, 'profiles/default/config'), { recursive: true });
    writeFileSync(join(folder, 'package.json'), JSON.stringify({ name: MICROSOFT, version: '1.24.2' }));
    for (const file of MICROSOFT_FILES) {
      const json =
        file === 'heft.json'
          ? {
              aliasesByName: { start: { actionName: 'build-watch' } },
              phasesByName: {
                build: { tasksByName: { 'set-env': { taskPlugin: { pluginPackage: '@rushstack/heft', pluginName: 'set-environment-variables-plugin', options: { environmentVariablesToSet: { A: '1' } } } } } },
                'package-solution': { tasksByName: { 'set-env': { taskPlugin: { pluginPackage: '@rushstack/heft', pluginName: 'set-environment-variables-plugin', options: { environmentVariablesToSet: { A: '1' } } } } } },
              },
            }
          : { fromMicrosoft: file };
      writeFileSync(join(folder, 'profiles/default/config', file), JSON.stringify(json));
    }
  }

  beforeAll(() => {
    project = realpathSync(mkdtempSync(join(tmpdir(), 'spfx-rig-')));
    mkdirSync(join(project, 'config'));
    writeFileSync(join(project, 'package.json'), JSON.stringify({ name: 'project', version: '1.0.0' }));
    writeFileSync(join(project, 'config/rig.json'), JSON.stringify({ rigPackageName: RIG }));
    writeFileSync(join(project, 'config/package-solution.json'), JSON.stringify({ solution: { version: '1.0.0.0' } }));
    // As npm installs it: the rig, and next to it what it depends on.
    const rig = join(project, 'node_modules', RIG);
    mkdirSync(rig, { recursive: true });
    cpSync(join(ROOT, 'package.json'), join(rig, 'package.json'));
    cpSync(join(ROOT, 'profiles'), join(rig, 'profiles'), { recursive: true });
    for (const name of Object.keys(PLUGINS)) {
      symlinkSync(dirname(require.resolve(`${name}/package.json`, { paths: [ROOT] })), join(project, 'node_modules', name));
    }
    writeMicrosoftRig();
  });

  afterAll(() => rmSync(project, { recursive: true, force: true }));

  it.each(MICROSOFT_FILES)('Heft finds %s in this rig, with what the file of Microsoft says', async (file) => {
    const rigConfig = await RigConfig.loadForProjectFolderAsync({ projectFolderPath: project });
    expect(rigConfig.rigFound).toBe(true);
    const loader = new ProjectConfigurationFile<{ fromMicrosoft?: string; aliasesByName?: object; heftPlugins?: Plugin[] }>({
      projectRelativeFilePath: `config/${file}`,
      jsonSchemaObject: { type: 'object' },
    });
    const config = await loader.loadConfigurationFileForProjectAsync(terminal, project, rigConfig);
    if (file === 'heft.json') {
      expect(config.aliasesByName).toMatchObject({ start: { actionName: 'build-watch' } });
      expect(config.heftPlugins).toHaveLength(1);
    } else {
      expect(config.fromMicrosoft).toBe(file);
    }
  });

  it('Heft loads the phases of both rigs, and the four plugins', () => {
    const bin = join(dirname(require.resolve('@rushstack/heft/package.json', { paths: [ROOT] })), 'bin/heft');
    const run = (...args: string[]): string => {
      const result = spawnSync(process.execPath, [bin, ...args], { cwd: project, encoding: 'utf8' });
      const output = `${result.stdout}${result.stderr}`;
      expect([result.status, output]).toEqual([0, output]);
      return output;
    };
    const output = run('build', '--verbose');
    // The task of the stand-in ran, and each plugin of this rig.
    expect(output).toMatch(/---- check-version started ----[^]*---- build started ----/);
    expect(output).toMatch(/\[build:set-env\] Setting environment variable A=1/);
    expect(output).toMatch(/\[build:stylelint\] No files match/);
    expect(output).toMatch(/\[build:spfx-doctor\] Checked the packages/);
    expect(output).toMatch(/\[check-version:version-sync\] The versions match/);
    expect(output).toMatch(/\[lifecycle:build-metrics-plugin\] Recorded this build/);
  });
});
