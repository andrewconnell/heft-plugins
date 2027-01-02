import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { buildCatalog, CATALOG_FILE, catalogText, checkCatalog, pluginPackages, readSnippet } from './setup-catalog.mts';

const NAME = '@andrewconnell/heft-sample-plugin';

function readme(json: string): string {
  return `# Sample\n\n## Install\n\n\`\`\`json\n{ "not": "this one" }\n\`\`\`\n\n## Configure\n\nCreate the file:\n\n\`\`\`json\n${json}\n\`\`\`\n\n## Options\n\n\`\`\`json\n{ "nor": "this one" }\n\`\`\`\n`;
}

const SNIPPET = JSON.stringify({
  extends: 'rig',
  phasesByName: {
    build: {
      tasksByName: {
        sample: { taskDependencies: ['webpack'], taskPlugin: { pluginPackage: NAME, options: { url: 'https://contoso.example' } } },
      },
    },
  },
});

function withRepo(files: Record<string, string>, use: (root: string) => void): void {
  const root = mkdtempSync(join(tmpdir(), 'setup-catalog-'));
  try {
    mkdirSync(join(root, 'heft-plugins/sample-plugin'), { recursive: true });
    mkdirSync(join(root, 'packages/heft-plugins/src'), { recursive: true });
    for (const [file, text] of Object.entries(files)) writeFileSync(join(root, file), text);
    use(root);
  } finally {
    rmSync(root, { recursive: true });
  }
}

const REPO = {
  'heft-plugins/sample-plugin/package.json': JSON.stringify({ name: NAME }),
  'heft-plugins/sample-plugin/README.md': readme(SNIPPET),
};

test('the catalog of this repo is what the READMEs say', () => {
  assert.deepEqual(checkCatalog(join(import.meta.dirname, '..')), []);
});

test('every plugin of this repo loads only packages of this repo', () => {
  const catalog = buildCatalog(join(import.meta.dirname, '..'));
  assert.ok(Object.keys(catalog).length > 20);
  for (const [slug, entry] of Object.entries(catalog)) {
    assert.ok(pluginPackages(entry.heftJson).includes(entry.package), slug);
    assert.doesNotMatch(JSON.stringify(entry.heftJson), /"options"/, slug);
  }
});

test('the snippet is the first JSON block under Configure, without the example options', () => {
  assert.deepEqual(readSnippet(readme(SNIPPET), NAME), {
    extends: 'rig',
    phasesByName: { build: { tasksByName: { sample: { taskDependencies: ['webpack'], taskPlugin: { pluginPackage: NAME } } } } },
  });
});

test('a lifecycle plugin loses its example options too', () => {
  const json = JSON.stringify({ heftPlugins: [{ pluginPackage: NAME, options: { file: 'a.json' } }] });
  assert.deepEqual(readSnippet(readme(json), NAME), { heftPlugins: [{ pluginPackage: NAME }] });
});

test('a README that the command cannot use is named', () => {
  assert.throws(() => readSnippet('# Sample\n\n## Install\n', NAME), /no "Configure" section/);
  assert.throws(() => readSnippet('# Sample\n\n## Configure\n\nText.\n\n## Options\n', NAME), /has no JSON block/);
  assert.throws(() => readSnippet(readme('{ "a": }'), NAME), /is not valid JSON/);
  assert.throws(() => readSnippet(readme('[]'), NAME), /must be an object/);
  assert.throws(() => readSnippet(readme('{ "phasesByName": {} }'), NAME), /must load @andrewconnell\/heft-sample-plugin/);
  const foreign = JSON.stringify({ heftPlugins: [{ pluginPackage: NAME }, { pluginPackage: 'other-plugin' }] });
  assert.throws(() => readSnippet(readme(foreign), NAME), /loads other-plugin, which the setup command cannot install/);
});

test('a catalog has each plugin by its short name, with its package and page', () => {
  withRepo(REPO, (root) => {
    const catalog = buildCatalog(root);
    assert.deepEqual(Object.keys(catalog), ['sample']);
    assert.equal(catalog.sample!.package, NAME);
    assert.equal(catalog.sample!.homepage, 'https://heftplugins.andrewconnell.com/plugins/sample/');
  });
});

test('a problem in a README names the plugin', () => {
  withRepo({ ...REPO, 'heft-plugins/sample-plugin/README.md': '# Sample\n' }, (root) => {
    assert.throws(() => buildCatalog(root), /^Error: heft-plugins\/sample-plugin: README\.md has no "Configure" section/);
  });
});

test('a catalog that is missing or old is reported, and a current one is not', () => {
  withRepo(REPO, (root) => {
    assert.match(checkCatalog(root)[0]!, /Run "node scripts\/setup-catalog\.mts"/);
    writeFileSync(join(root, CATALOG_FILE), '{}\n');
    assert.equal(checkCatalog(root).length, 1);
    writeFileSync(join(root, CATALOG_FILE), catalogText(root));
    assert.deepEqual(checkCatalog(root), []);
    assert.match(readFileSync(join(root, CATALOG_FILE), 'utf8'), /heft-sample-plugin/);
  });
});
