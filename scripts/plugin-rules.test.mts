import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { checkPackage, publishedPackages } from './plugin-rules.mts';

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
  ['Heft as a dependency', editJson('package.json', (p) => { p.dependencies['@rushstack/heft'] = '1.4.3'; }), /peer/],
  ['no Heft peer', editJson('package.json', (p) => { delete p.peerDependencies; }), /peer/],
  ['no files list', editJson('package.json', (p) => { delete p.files; }), /files/],
  ['source in the package', editJson('package.json', (p) => { p.files.push('src/'); }), /src\//],
  ['no license file', (dir) => rmSync(join(dir, 'LICENSE')), /LICENSE/],
  ['no README', (dir) => rmSync(join(dir, 'README.md')), /README\.md/],
  ['an option without a description', editJson(SCHEMA, (s) => { s.properties = { files: { type: 'array' } }; }), /files.*description/],
  ['an option nested in a list without a description', editJson(SCHEMA, (s) => {
    s.properties = { rules: { description: 'x', type: 'array', items: { properties: { name: { type: 'string' } } } } };
  }), /rules\.name.*description/],
  ['a schema that allows unknown options', editJson(SCHEMA, (s) => { delete s.additionalProperties; }), /additionalProperties/],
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
