import { parse } from 'jsonc-parser';
import { readCatalog, type CatalogEntry } from './catalog.js';
import { packagesOf, planHeftJson, SetupError } from './heftJson.js';

const catalog = readCatalog();
const stylelint = catalog.stylelint!;
const RIG = '@microsoft/spfx-web-build-rig/profiles/default/config/heft.json';

/** A file as a person writes it: comments, their own task, and their own layout. */
const EXISTING = `// Build settings of this project.
{
  "$schema": "https://developer.microsoft.com/json-schemas/heft/v0/heft.schema.json",
  "extends": "${RIG}",
  "phasesByName": {
    "build": {
      /* Our own check. */
      "tasksByName": {
        "own-check": { "taskPlugin": { "pluginPackage": "own-check-plugin", "options": { "strict": true } } } // keep this
      }
    }
  }
}
`;

function plan(current: string | undefined, plugin: CatalogEntry = stylelint): string {
  return planHeftJson(current, plugin).text;
}

describe('planHeftJson', () => {
  it('creates the file of the README when there is none', () => {
    const result = planHeftJson(undefined, stylelint);
    expect(result).toMatchObject({ created: true, changed: true });
    expect(JSON.parse(result.text)).toEqual({
      $schema: 'https://developer.microsoft.com/json-schemas/heft/v0/heft.schema.json',
      extends: RIG,
      phasesByName: { build: { tasksByName: { stylelint: { taskPlugin: { pluginPackage: '@andrewconnell/heft-stylelint-plugin' } } } } },
    });
    expect(result.text.endsWith('}\n')).toBe(true);
  });

  it('adds a task, and keeps the comments and the entries of the file', () => {
    const result = planHeftJson(EXISTING, stylelint);
    expect(result).toMatchObject({ created: false, changed: true });
    // The only changes: a comma after the last task, and the new task.
    const added = [
      '        "stylelint": {',
      '          "taskPlugin": {',
      '            "pluginPackage": "@andrewconnell/heft-stylelint-plugin"',
      '          }',
      '        }',
    ];
    const lines = EXISTING.split('\n');
    const at = lines.findIndex((line) => line.endsWith('// keep this'));
    lines[at] = lines[at]!.replace(' // keep this', ', // keep this');
    lines.splice(at + 1, 0, ...added);
    expect(result.text).toBe(lines.join('\n'));
    expect(parse(result.text)).toEqual({
      $schema: 'https://developer.microsoft.com/json-schemas/heft/v0/heft.schema.json',
      extends: RIG,
      phasesByName: {
        build: {
          tasksByName: {
            'own-check': { taskPlugin: { pluginPackage: 'own-check-plugin', options: { strict: true } } },
            stylelint: { taskPlugin: { pluginPackage: '@andrewconnell/heft-stylelint-plugin' } },
          },
        },
      },
    });
  });

  it('changes nothing the second time', () => {
    const once = plan(EXISTING);
    expect(planHeftJson(once, stylelint)).toEqual({ text: once, created: false, changed: false });
    const created = plan(undefined);
    expect(planHeftJson(created, stylelint)).toEqual({ text: created, created: false, changed: false });
  });

  it('adds several plugins to one file, one after the other', () => {
    let text: string | undefined;
    for (const plugin of Object.values(catalog)) text = plan(text, plugin);
    const again = Object.values(catalog).reduce((current, plugin) => plan(current, plugin), text!);
    expect(again).toBe(text);
    const config = parse(text!) as { heftPlugins: unknown[]; phasesByName: Record<string, { phaseDependencies?: string[]; tasksByName?: object }> };
    expect(config.heftPlugins).toEqual([{ pluginPackage: '@andrewconnell/heft-build-metrics-plugin' }]);
    expect(config.phasesByName.build!.phaseDependencies).toEqual(['check-env', 'check-version']);
    expect(Object.keys(config.phasesByName['check-env']!.tasksByName!)).toEqual(['app-configuration', 'env-validator', 'key-vault']);
    // the source-map-upload plugin's config also has the source-maps task, which is there once
    expect(text!.split('"@andrewconnell/heft-source-maps-plugin"')).toHaveLength(2);
  });

  it.each(Object.entries(catalog))('adds %s to a file with its "$schema" and "extends" as they were', (_name, plugin) => {
    const current = '{\n\t"$schema": "mine",\n\t"extends": "my-rig/heft.json"\n}\n';
    const config = parse(plan(current, plugin)) as Record<string, unknown>;
    const { $schema, extends: rig, ...added } = plugin.heftJson;
    expect([$schema, rig]).toEqual([expect.any(String), RIG]);
    expect(config).toEqual({ $schema: 'mine', extends: 'my-rig/heft.json', ...added });
  });

  it('writes into objects and lists that are on one line', () => {
    expect(plan('{ "phasesByName": { "build": {} } }\n')).toBe(
      [
        '{ "phasesByName": { "build": {',
        '  "tasksByName": {',
        '    "stylelint": {',
        '      "taskPlugin": {',
        '        "pluginPackage": "@andrewconnell/heft-stylelint-plugin"',
        '      }',
        '    }',
        '  }',
        '} } }',
        '',
      ].join('\n')
    );
    const text = plan('{\n  "heftPlugins": [{ "pluginPackage": "other" }]\n}\n', catalog['build-metrics']!);
    expect(text).toBe('{\n  "heftPlugins": [{ "pluginPackage": "other" },\n    {\n      "pluginPackage": "@andrewconnell/heft-build-metrics-plugin"\n    }\n  ]\n}\n');
  });

  it('writes after a comment that follows the last entry, and keeps a last comma', () => {
    const current = '{\n  "phasesByName": {\n    "build": {\n      "tasksByName": {\n        "a": {},\n        // "b": {}\n      }\n    }\n  }\n}\n';
    expect(plan(current)).toBe(
      current.replace('        // "b": {}\n', '        // "b": {}\n        "stylelint": {\n          "taskPlugin": {\n            "pluginPackage": "@andrewconnell/heft-stylelint-plugin"\n          }\n        }\n')
    );
  });

  it('writes into an object that has only a comment', () => {
    const current = '{\n    "phasesByName": {\n        "build": {\n            "tasksByName": {\n                // none yet\n            }\n        }\n    }\n}\n';
    const text = plan(current);
    expect(text).toContain('                // none yet\n                "stylelint": {\n                    "taskPlugin": {\n');
    expect(text.endsWith('                }\n            }\n        }\n    }\n}\n')).toBe(true);
  });

  it('keeps tabs and Windows line ends', () => {
    const text = plan('{\r\n\t"phasesByName": {\r\n\t\t"build": {}\r\n\t}\r\n}\r\n');
    expect(text).toContain('\r\n\t\t\t"tasksByName": {\r\n\t\t\t\t"stylelint": {\r\n');
    expect(text.replace(/\r\n/g, '')).not.toContain('\n');
  });

  it('adds to the lists of a phase, and keeps what they have', () => {
    const current = '{ "phasesByName": { "build": { "phaseDependencies": ["mine"] } } }';
    const config = parse(plan(current, catalog['env-validator']!)) as { phasesByName: { build: { phaseDependencies: string[] } } };
    expect(config.phasesByName.build.phaseDependencies).toEqual(['mine', 'check-env']);
  });

  it('adds a plugin for the whole build to the ones that are there', () => {
    const current = '{\n  "heftPlugins": [\n    { "pluginPackage": "other" } // theirs\n  ]\n}\n';
    const text = plan(current, catalog['build-metrics']!);
    expect(text).toContain('// theirs');
    expect(parse(text)).toEqual({ heftPlugins: [{ pluginPackage: 'other' }, { pluginPackage: '@andrewconnell/heft-build-metrics-plugin' }] });
  });

  it('leaves a plugin alone that is already there with options', () => {
    const lifecycle = '{ "heftPlugins": [{ "pluginPackage": "@andrewconnell/heft-build-metrics-plugin", "options": { "file": "a.json" } }] }';
    expect(planHeftJson(lifecycle, catalog['build-metrics']!).changed).toBe(false);
    const task = '{ "phasesByName": { "build": { "tasksByName": { "stylelint": { "taskPlugin": { "pluginPackage": "@andrewconnell/heft-stylelint-plugin", "options": { "failOn": "never" } } } } } } }';
    expect(planHeftJson(task, stylelint).changed).toBe(false);
  });

  it('leaves a plugin alone that the person moved to another task or phase', () => {
    const moved = '{ "phasesByName": { "checks": { "tasksByName": { "styles": { "taskPlugin": { "pluginPackage": "@andrewconnell/heft-env-validator-plugin" } } } } } }';
    expect(planHeftJson(moved, catalog['env-validator']!).changed).toBe(false);
  });

  it('does not add a second task for a package that another task loads', () => {
    const current = '{ "phasesByName": { "build": { "tasksByName": { "maps": { "taskPlugin": { "pluginPackage": "@andrewconnell/heft-source-maps-plugin" } } } } } }';
    const config = parse(plan(current, catalog['source-map-upload']!)) as { phasesByName: { build: { tasksByName: object } } };
    expect(Object.keys(config.phasesByName.build.tasksByName)).toEqual(['maps', 'source-map-upload']);
  });

  it('fails when a task has the name and loads something else, and names the task', () => {
    const current = '{ "phasesByName": { "build": { "tasksByName": { "lint": { "taskPlugin": { "pluginPackage": "my-lint" } } } } } }';
    expect(() => plan(current, catalog.eslint)).toThrow(SetupError);
    expect(() => plan(current, catalog.eslint)).toThrow(
      /^config\/heft\.json already has a task "lint" in the phase "build", and it does not load @andrewconnell\/heft-eslint-plugin\. Rename or remove that task .*plugins\/eslint\/$/
    );
  });

  it.each([
    ['{ "phasesByName": [] }', /^config\/heft\.json: "phasesByName" must be an object\. Fix it/],
    ['{ "phasesByName": { "build": "x" } }', /"phasesByName\.build" must be an object/],
    ['{ "phasesByName": { "build": { "tasksByName": 1 } } }', /"phasesByName\.build\.tasksByName" must be an object/],
  ])('fails when %s has a value of the wrong kind, and names it', (current, message) => {
    expect(() => plan(current)).toThrow(message);
  });

  it('fails when a list is not a list', () => {
    expect(() => plan('{ "heftPlugins": {} }', catalog['build-metrics']!)).toThrow(/"heftPlugins" must be a list/);
  });

  it('fails when the file is not JSON, and says where and what to do', () => {
    expect(() => plan('{\n  "phasesByName": {\n    "build": \n  }\n}\n')).toThrow(
      /^config\/heft\.json cannot be read: ValueExpected at line 4, column 3\. Fix the JSON there, or delete the file so that the command creates it\. Then run the command again\.$/
    );
    expect(() => plan('')).toThrow(/^config\/heft\.json cannot be read: /);
    expect(() => plan('[]')).toThrow(/^config\/heft\.json cannot be read: it must hold a JSON object/);
  });

  it('reads a file with a comma after the last entry', () => {
    const text = plan('{\n  "phasesByName": {\n    "build": {},\n  },\n}\n');
    expect((parse(text, [], { allowTrailingComma: true }) as { phasesByName: { build: object } }).phasesByName.build).toHaveProperty('tasksByName.stylelint');
  });
});

describe('packagesOf', () => {
  it('is the plugin itself', () => {
    expect(packagesOf(stylelint)).toEqual(['@andrewconnell/heft-stylelint-plugin']);
    expect(packagesOf(catalog['build-metrics']!)).toEqual(['@andrewconnell/heft-build-metrics-plugin']);
  });

  it('has the other plugin that a config needs, as the README installs it', () => {
    expect(packagesOf(catalog['source-map-upload']!)).toEqual(['@andrewconnell/heft-source-maps-plugin', '@andrewconnell/heft-source-map-upload-plugin']);
  });
});
