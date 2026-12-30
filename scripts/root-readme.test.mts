import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { checkRootReadme } from './root-readme.mts';

const PAGE = '[one](https://heftplugins.andrewconnell.com/plugins/one/)';
const RUNBOOK = '[Runbook](https://heftplugins.andrewconnell.com/plugins/one/llms.txt)';
const NPM = '[npm](https://www.npmjs.com/package/@andrewconnell/heft-one-plugin)';
const ROW = `| ${PAGE} | Does one thing | ${NPM} | ${RUNBOOK} |`;

/** Checks a repo with one webpack plugin, `one`, and this README. */
function problemsWith(readme: string | undefined, version = '0.1.0'): string[] {
  const root = mkdtempSync(join(tmpdir(), 'root-readme-'));
  try {
    const folder = 'heft-plugins/one-plugin';
    mkdirSync(join(root, folder), { recursive: true });
    writeFileSync(join(root, folder, 'package.json'), JSON.stringify({ name: '@andrewconnell/heft-one-plugin', category: 'webpack' }));
    writeFileSync(join(root, '.release-please-manifest.json'), JSON.stringify({ [folder]: version }));
    if (readme !== undefined) writeFileSync(join(root, 'README.md'), readme);
    return checkRootReadme(root);
  } finally {
    rmSync(root, { recursive: true });
  }
}

test('the README of this repo lists every released plugin', () => {
  assert.deepEqual(checkRootReadme(join(import.meta.dirname, '..')), []);
});

test('accepts a released plugin with a complete row in its category', () => {
  assert.deepEqual(problemsWith(`## Plugins\n\n### Webpack\n\n${ROW}\n`), []);
});

test('accepts a missing plugin that is not released', () => {
  assert.deepEqual(problemsWith('# Plugins\n', '0.0.0'), []);
});

test('accepts a listed plugin that is not released, so that its row can come first', () => {
  assert.deepEqual(problemsWith(`### Webpack\n\n${ROW}\n`, '0.0.0'), []);
});

test('covers a package that is not a Heft plugin', () => {
  const root = mkdtempSync(join(tmpdir(), 'root-readme-'));
  try {
    const folder = 'packages/jest-config-spfx';
    mkdirSync(join(root, folder), { recursive: true });
    writeFileSync(join(root, folder, 'package.json'), JSON.stringify({ name: '@andrewconnell/jest-config-spfx', category: 'testing' }));
    writeFileSync(join(root, '.release-please-manifest.json'), JSON.stringify({ [folder]: '0.1.0' }));
    writeFileSync(join(root, 'README.md'), '### Testing\n');
    const problems = checkRootReadme(root);
    assert.equal(problems.length, 1);
    assert.match(problems[0]!, /"### Testing".*\/plugins\/jest-config-spfx\/,/);
  } finally {
    rmSync(root, { recursive: true });
  }
});

const broken: [name: string, readme: string | undefined, expected: RegExp][] = [
  ['no README', undefined, /README\.md is missing/],
  ['a released plugin that is not listed', '### Webpack\n', /heft-one-plugin.*"### Webpack"/],
  ['a plugin that only the text mentions', `### Webpack\n\n${PAGE} ${NPM} ${RUNBOOK}\n`, /heft-one-plugin/],
  ['a plugin in the wrong category', `### Webpack\n\n### Code quality\n\n${ROW}\n`, /"### Webpack"/],
  ['a plugin after the categories', `### Webpack\n\n## More\n\n${ROW}\n`, /"### Webpack"/],
  ['a row without the page', `### Webpack\n\n${ROW.replace(PAGE, 'one')}\n`, /plugins\/one\//],
  ['a row without the npm package', `### Webpack\n\n${ROW.replace(NPM, '')}\n`, /npmjs\.com/],
  ['a row without the runbook', `### Webpack\n\n${ROW.replace(RUNBOOK, '')}\n`, /llms\.txt/],
];

for (const [name, readme, expected] of broken) {
  test(`reports ${name}`, () => {
    const problems = problemsWith(readme);
    assert.equal(problems.length, 1);
    assert.match(problems[0]!, expected);
  });
}
