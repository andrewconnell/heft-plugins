import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { checkPackage, checkRegistration, pageSlug, publishedPackages, siteLinks } from './plugin-rules.mts';

const ROOT = join(import.meta.dirname, '..');
const FOLDER = 'heft-plugins/stylelint-plugin';

/** Checks a copy of the stylelint plugin after `change` has broken it. */
function problemsAfter(change: (dir: string) => void, folder = FOLDER): string[] {
  const root = mkdtempSync(join(tmpdir(), 'plugin-rules-'));
  try {
    const dir = join(root, folder);
    cpSync(join(ROOT, FOLDER), dir, {
      recursive: true,
      filter: (source) => !/\/(node_modules|lib|temp|\.heft)$/.test(source),
    });
    change(dir);
    return checkPackage(root, folder);
  } finally {
    rmSync(root, { recursive: true });
  }
}

/** Applies `edit` to a JSON file in the package. */
function editJson(file: string, edit: (json: any) => void): (dir: string) => void { // reason: test data of any shape
  return (dir) => {
    const path = join(dir, file);
    const json = JSON.parse(readFileSync(path, 'utf8'));
    edit(json);
    writeFileSync(path, JSON.stringify(json));
  };
}

function editReadme(edit: (text: string) => string): (dir: string) => void {
  return (dir) => {
    const path = join(dir, 'README.md');
    writeFileSync(path, edit(readFileSync(path, 'utf8')));
  };
}

const LINKS = siteLinks('stylelint');
const SCHEMA = 'src/schemas/heft-stylelint-plugin.schema.json';

test('finds the published packages in rush.json', () => {
  assert.ok(publishedPackages(ROOT).includes(FOLDER));
  assert.ok(!publishedPackages(ROOT).some((folder) => folder.startsWith('test-projects/')));
});

test('every published package meets the rules', () => {
  const problems = publishedPackages(ROOT).flatMap((folder) => checkPackage(ROOT, folder));
  assert.deepEqual(problems, []);
});

const broken: [name: string, change: (dir: string) => void, expected: RegExp][] = [
  ['an install script', editJson('package.json', (p) => { p.scripts.postinstall = 'node x.js'; }), /postinstall/],
  ['a telemetry dependency', editJson('package.json', (p) => { p.dependencies.applicationinsights = '3.0.0'; }), /applicationinsights/],
  ['a scoped telemetry dependency', editJson('package.json', (p) => { p.optionalDependencies = { '@opentelemetry/api': '1.0.0' }; }), /@opentelemetry\/api/],
  ['the wrong name', editJson('package.json', (p) => { p.name = '@voitanos/heft-stylelint-plugin'; }), /name/],
  ['the wrong repository', editJson('package.json', (p) => { p.repository.url = 'git+https://github.com/Voitanos/heft-plugins.git'; }), /repository/],
  ['the wrong directory', editJson('package.json', (p) => { p.repository.directory = 'elsewhere'; }), /directory/],
  ['a homepage on GitHub', editJson('package.json', (p) => { p.homepage = 'https://github.com/andrewconnell/heft-plugins#readme'; }), /homepage must be https:\/\/heftplugins\.andrewconnell\.com\/plugins\/stylelint\/$/],
  ['a README without links to the site', editReadme((text) => text.replace(LINKS, '')), /README\.md must have this line once/],
  ['links to the site below the first section', editReadme((text) => `${text.replace(LINKS, '')}\n${LINKS}\n`), /README\.md must have this line once/],
  ['links to the page of another plugin', editReadme((text) => text.replace(LINKS, siteLinks('webpack-config-dump'))), /README\.md must have this line once/],
  ['links to the site inside another paragraph', editReadme((text) => text.replace(`${LINKS}\n\n`, `${LINKS}\n`)), /README\.md must have this line once/],
  ['links to the site twice', editReadme((text) => text.replace(LINKS, `${LINKS}\n\n${LINKS}`)), /README\.md must have this line once/],
  ['Heft as a dependency', editJson('package.json', (p) => { p.dependencies['@rushstack/heft'] = '1.4.3'; }), /peer/],
  ['no Heft peer', editJson('package.json', (p) => { delete p.peerDependencies; }), /peer/],
  ['no files list', editJson('package.json', (p) => { delete p.files; }), /files/],
  ['source in the package', editJson('package.json', (p) => { p.files.push('src/'); }), /src\//],
  ['no license file', (dir) => rmSync(join(dir, 'LICENSE')), /LICENSE/],
  ['another copyright holder', (dir) => writeFileSync(join(dir, 'LICENSE'), 'MIT License\n\nCopyright (c) Someone Else\n'), /LICENSE.*Andrew Connell/],
  ['a README that is not finished', (dir) => writeFileSync(join(dir, 'README.md'), `# X\n\n${LINKS}\n\nTODO: write this\n`), /README\.md still says TODO/],
  ['snippets that differ', (dir) => {
    writeFileSync(join(dir, 'README.md'), `# X\n\n${LINKS}\n\n\`\`\`json\n{ "a": 1 }\n\`\`\`\n`);
    writeFileSync(join(dir, 'RUNBOOK.md'), '1. x\n\n   ```json\n   { "a": 2 }\n   ```\n');
  }, /snippets.*differ/],
  ['no README', (dir) => rmSync(join(dir, 'README.md')), /README\.md/],
  ['an option without a description', editJson(SCHEMA, (s) => { s.properties = { files: { type: 'array' } }; }), /files.*description/],
  ['an option nested in a list without a description', editJson(SCHEMA, (s) => {
    s.properties = { rules: { description: 'x', type: 'array', items: { properties: { name: { type: 'string' } } } } };
  }), /rules\.name.*description/],
  ['a schema that allows unknown options', editJson(SCHEMA, (s) => { delete s.additionalProperties; }), /additionalProperties/],
  ['lib missing from the files list', editJson('package.json', (p) => { p.files = ['heft-plugin.json']; }), /"files" must include lib/],
  ['the manifest missing from the files list', editJson('package.json', (p) => { p.files = ['lib/']; }), /"files" must include heft-plugin\.json/],
  ['source packed through main', editJson('package.json', (p) => { p.main = 'src/index.ts'; }), /main/],
  ['source packed through bin', editJson('package.json', (p) => { p.bin = { x: './src/cli.ts' }; }), /bin/],
  ['no category', editJson('package.json', (p) => { delete p.category; }), /category must be one of quality, /],
  ['an unknown category', editJson('package.json', (p) => { p.category = 'toString'; }), /category must be one of quality, /],
  ['the category of the packages that are not plugins', editJson('package.json', (p) => { p.category = 'presets-and-tools'; }), /category must be one of quality, .*reporting, not presets-and-tools, which is for the packages in packages\/$/],
  ['no test script', editJson('package.json', (p) => { delete p.scripts.test; }), /test script/],
  ['a native build', (dir) => writeFileSync(join(dir, 'binding.gyp'), '{}'), /binding\.gyp/],
  ['telemetry behind an alias', editJson('package.json', (p) => { p.dependencies.usage = 'npm:applicationinsights@3.0.0'; }), /usage/],
  ['Heft as an optional dependency', editJson('package.json', (p) => { p.optionalDependencies = { '@rushstack/heft': '1.4.3' }; }), /peer/],
  ['a manifest without an options schema', editJson('heft-plugin.json', (m) => { delete m.taskPlugins[0].optionsSchema; }), /optionsSchema/],
  ['a manifest that names a missing schema', editJson('heft-plugin.json', (m) => { m.taskPlugins[0].optionsSchema = './lib/schemas/nope.json'; }), /nope\.json/],
  ['no manifest', (dir) => rmSync(join(dir, 'heft-plugin.json')), /heft-plugin\.json is missing/],
  ['an option with a blank description', editJson(SCHEMA, (s) => { s.properties = { files: { description: ' ' } }; }), /files.*description/],
  ['an undescribed option inside anyOf', editJson(SCHEMA, (s) => {
    s.properties = { rule: { description: 'x', anyOf: [{ properties: { name: {} } }] } };
  }), /rule\.name.*description/],
  ['an undescribed option inside definitions', editJson(SCHEMA, (s) => {
    s.definitions = { rule: { properties: { name: {} } } };
  }), /name.*description/],
];

for (const [name, change, expected] of broken) {
  test(`reports ${name}`, () => {
    const problems = problemsAfter(change);
    assert.equal(problems.length, 1, problems.join('\n'));
    assert.match(problems[0]!, expected);
  });
}

test('an unchanged copy has no problems', () => {
  assert.deepEqual(problemsAfter(() => {}), []);
});

test('names the page of a plugin and of another package', () => {
  assert.equal(pageSlug('heft-plugins/stylelint-plugin'), 'stylelint');
  assert.equal(pageSlug('packages/jest-config-spfx'), 'jest-config-spfx');
  assert.equal(pageSlug('packages/x-plugin'), 'x-plugin');
});

/** Turns the copy of the stylelint plugin into a package without Heft. */
function asPackage(dir: string): void {
  rmSync(join(dir, 'heft-plugin.json'));
  editJson('package.json', (p) => {
    p.name = '@andrewconnell/jest-config-spfx';
    p.homepage = 'https://heftplugins.andrewconnell.com/plugins/jest-config-spfx/';
    p.repository.directory = 'packages/jest-config-spfx';
    p.category = 'presets-and-tools';
    p.files = ['lib/'];
    delete p.peerDependencies;
  })(dir);
  editReadme((text) => text.replace(LINKS, siteLinks('jest-config-spfx')))(dir);
}

test('a package that is not a Heft plugin needs a page, and nothing about Heft', () => {
  const problems = (change: (dir: string) => void) =>
    problemsAfter((dir) => { asPackage(dir); change(dir); }, 'packages/jest-config-spfx');
  assert.deepEqual(problems(() => {}), []);
  const example = '\n```json\n{ "extends": "@andrewconnell/jest-config-spfx/react" }\n```\n';
  assert.deepEqual(problems(editReadme((text) => text.replace('\n## ', `${example}\n## `))), []);
  assert.match(problems(editJson('package.json', (p) => { delete p.homepage; })).join(), /homepage must be/);
  assert.match(problems(editJson('package.json', (p) => { delete p.category; })).join(), /category must be presets-and-tools, not undefined/);
  assert.match(problems(editJson('package.json', (p) => { p.category = 'testing'; })).join(), /category must be presets-and-tools, not testing\. The other categories are for Heft plugins/);
  assert.match(problems(editReadme((text) => text.replace(siteLinks('jest-config-spfx'), ''))).join(), /README\.md must have this line once/);
});

test('only a package that is not a Heft plugin can pack profiles, as a rig does', () => {
  const profiles = editJson('package.json', (p) => { p.files.push('profiles/'); });
  assert.deepEqual(problemsAfter((dir) => { asPackage(dir); profiles(dir); }, 'packages/jest-config-spfx'), []);
  assert.match(problemsAfter(profiles).join(), /"files" must not include profiles\//);
});

test('accepts other ways to write the files list', () => {
  const change = editJson('package.json', (p) => { p.files = ['./lib', '!lib/**/*.spec.*', 'heft-plugin.json']; });
  assert.deepEqual(problemsAfter(change), []);
});

for (const years of ['', '2026 ', '2025-2026 ']) {
  test(`accepts a license with the years "${years.trim()}"`, () => {
    const license = `MIT License\n\nCopyright (c) ${years}Andrew Connell\n`;
    assert.deepEqual(problemsAfter((dir) => writeFileSync(join(dir, 'LICENSE'), license)), []);
  });
}

test('reports a package folder that would not be built or released', () => {
  const root = mkdtempSync(join(tmpdir(), 'plugin-rules-'));
  try {
    for (const name of ['good', 'no-release', 'unregistered', 'wrong-component']) {
      mkdirSync(join(root, 'heft-plugins', name), { recursive: true });
      writeFileSync(join(root, 'heft-plugins', name, 'package.json'), '{}');
    }
    writeFileSync(join(root, 'rush.json'), JSON.stringify({
      projects: [
        { projectFolder: 'heft-plugins/good' },
        { projectFolder: 'heft-plugins/no-release' },
        { projectFolder: 'heft-plugins/wrong-component' },
      ],
    }));
    writeFileSync(join(root, 'release-please-config.json'), JSON.stringify({
      packages: {
        'heft-plugins/good': { component: 'heft-good' },
        'heft-plugins/unregistered': { component: 'heft-unregistered' },
        'heft-plugins/wrong-component': { component: 'wrong-component' },
      },
    }));
    writeFileSync(join(root, '.release-please-manifest.json'), JSON.stringify({
      'heft-plugins/good': '0.0.0',
      'heft-plugins/unregistered': '0.0.0',
      'heft-plugins/wrong-component': '0.0.0',
    }));
    const problems = checkRegistration(root);
    assert.equal(problems.length, 4, problems.join('\n'));
    assert.match(problems[0]!, /no-release.*release-please-config\.json/);
    assert.match(problems[1]!, /no-release.*release-please-manifest\.json/);
    assert.match(problems[2]!, /unregistered.*rush\.json/);
    assert.match(problems[3]!, /wrong-component.*heft-wrong-component/);
    assert.equal(publishedPackages(root).length, 4);
  } finally {
    rmSync(root, { recursive: true });
  }
});

test('every package folder is registered with Rush', () => {
  assert.deepEqual(checkRegistration(ROOT), []);
});
