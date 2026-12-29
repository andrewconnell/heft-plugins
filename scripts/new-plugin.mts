import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';

// Creates a plugin and its test project from templates/, and registers it.
//
//   node scripts/new-plugin.mts <name> "<description>"
//
// Then run `rush update`. See templates/README.md.

// Tasks in SPFx's own build. A second task with such a name would merge
// with it.
const RIG_TASKS = [
  'set-browserslist-ignore-old-data-env-var', 'sass', 'static-asset-typings',
  'typescript', 'lint', 'copy-javascript',
  'configure-webpack', 'third-party-externals-configure-webpack', 'configure-webpack-serve',
  'customize-configure-webpack', 'webpack-patch', 'copilot-agent',
  'webpack',
];

/** Copies a template, and fills in the placeholders in paths and files. */
function fill(from: string, to: string, fillIn: (text: string, json: boolean) => string): void {
  for (const entry of readdirSync(from, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const source = join(entry.parentPath, entry.name);
    const target = join(to, fillIn(relative(from, source), false));
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, fillIn(readFileSync(source, 'utf8'), source.endsWith('.json')));
  }
}

function editJson(path: string, edit: (json: any) => void): void { // reason: three files of different shapes
  const json = JSON.parse(readFileSync(path, 'utf8'));
  edit(json);
  writeFileSync(path, `${JSON.stringify(json, null, 2)}\n`);
}

export function createPlugin(root: string, name: string, description: string): void {
  if (!/^[a-z][a-z0-9]*(-[a-z0-9]+)*$/.test(name) || name.startsWith('heft-') || name.endsWith('-plugin')) {
    throw new Error(`The name is the part between "heft-" and "-plugin", such as webpack-config-dump. "${name}" is not one`);
  }
  if (RIG_TASKS.includes(name)) throw new Error(`The name "${name}" is taken: it is a task in Microsoft's build`);
  if (!description || description.includes('\n')) throw new Error('Give a description, in one sentence');

  const folder = `heft-plugins/${name}-plugin`;
  const project = `test-projects/${name}-plugin`;
  for (const path of [folder, project]) {
    if (existsSync(join(root, path))) throw new Error(`${path} exists`);
  }

  // rush.json has comments, so add to its text.
  const rushPath = join(root, 'rush.json');
  const rush = readFileSync(rushPath, 'utf8');
  const entry = `    {
      "packageName": "@andrewconnell/heft-${name}-plugin",
      "projectFolder": "${folder}",
      "reviewCategory": "plugins"
    }`;
  const updated = rush.replace(/("projects": \[[\s\S]*?\n    \})(\n  \])/, (_match, projects: string, end: string) => `${projects},\n${entry}${end}`);
  if (updated === rush) throw new Error('Could not find the projects in rush.json');

  const className = name.replace(/(^|-)([a-z0-9])/g, (_match, _dash, letter: string) => letter.toUpperCase());
  const fillIn = (text: string, json: boolean): string =>
    text
      .replaceAll('{{name}}', name)
      .replaceAll('{{Name}}', className)
      .replaceAll('{{description}}', () => (json ? JSON.stringify(description).slice(1, -1) : description));
  fill(join(root, 'templates/heft-plugin'), join(root, folder), fillIn);
  fill(join(root, 'templates/test-project'), join(root, project), fillIn);

  editJson(join(root, 'release-please-config.json'), (json) => {
    json.packages[folder] = { component: `heft-${name}-plugin` };
  });
  editJson(join(root, '.release-please-manifest.json'), (json) => {
    json[folder] = '0.0.0';
  });

  writeFileSync(rushPath, updated);
}

if (import.meta.main) {
  const [name = '', description = '', ...rest] = process.argv.slice(2);
  if (rest.length > 0) throw new Error('Put the description in quotes');
  createPlugin(join(import.meta.dirname, '..'), name, description);
  console.log(`Created heft-plugins/${name}-plugin and test-projects/${name}-plugin. Next: rush update`);
}
