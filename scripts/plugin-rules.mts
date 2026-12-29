import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { basename, join } from 'node:path';

// Checks the rules in .claude/rules/PLUGIN.md that a script can test.
// Run it with `node scripts/plugin-rules.mts`.

const REPO = 'andrewconnell/heft-plugins';
const INSTALL_SCRIPTS = ['preinstall', 'install', 'postinstall', 'prepare'];
const TELEMETRY = /applicationinsights|opentelemetry|monitor-opentelemetry|posthog|mixpanel|amplitude|sentry|segment\/analytics|google-analytics/i;
const ALLOWED_FILES = new Set(['lib', 'heft-plugin.json', 'README.md', 'RUNBOOK.md', 'LICENSE', 'package.json']);
const DEPENDENCY_FIELDS = ['dependencies', 'optionalDependencies', 'peerDependencies'] as const;

interface PackageJson {
  name?: string;
  files?: string[];
  scripts?: Record<string, string>;
  repository?: { url?: string; directory?: string };
  dependencies?: Record<string, string>;
  optionalDependencies?: Record<string, string>;
  peerDependencies?: Record<string, string>;
}

interface Schema {
  description?: string;
  properties?: Record<string, Schema>;
  items?: Schema;
  additionalProperties?: unknown;
}

interface RushJson {
  projects: { projectFolder: string; shouldPublish?: boolean; versionPolicyName?: string }[];
}

function readJson<T>(path: string): T {
  // Rush allows comment lines in its files.
  return JSON.parse(readFileSync(path, 'utf8').replace(/^\s*\/\/.*$/gm, '')) as T;
}

/** The folders of every project that Rush may publish. */
export function publishedPackages(root: string): string[] {
  return readJson<RushJson>(join(root, 'rush.json'))
    .projects.filter((p) => p.shouldPublish || p.versionPolicyName)
    .map((p) => p.projectFolder);
}

/** Options with no description, as dotted paths such as `rules.name`. */
function undescribed(schema: Schema, path: string[] = []): string[] {
  const nested = schema.items ? undescribed(schema.items, path) : [];
  const own = Object.entries(schema.properties ?? {}).flatMap(([name, option]) => {
    const here = [...path, name];
    return [...(option.description ? [] : [here.join('.')]), ...undescribed(option, here)];
  });
  return [...nested, ...own];
}

/** Returns one message for each rule that the package in `folder` breaks. */
export function checkPackage(root: string, folder: string): string[] {
  const dir = join(root, folder);
  const pkg = readJson<PackageJson>(join(dir, 'package.json'));
  const problems: string[] = [];
  const report = (message: string): void => void problems.push(`${folder}: ${message}`);

  const isPlugin = folder.startsWith('heft-plugins/');
  const name = `@andrewconnell/${isPlugin ? 'heft-' : ''}${basename(folder)}`;
  if (pkg.name !== name) report(`package.json name must be ${name}, not ${pkg.name}`);
  if (pkg.repository?.url !== `git+https://github.com/${REPO}.git`) {
    report(`package.json repository.url must point to ${REPO}`);
  }
  if (pkg.repository?.directory !== folder) report(`package.json repository.directory must be ${folder}`);

  for (const script of INSTALL_SCRIPTS) {
    if (pkg.scripts?.[script]) report(`package.json must not have the install script "${script}"`);
  }
  for (const field of DEPENDENCY_FIELDS) {
    for (const dependency of Object.keys(pkg[field] ?? {})) {
      if (TELEMETRY.test(dependency)) report(`${field} must not include telemetry: ${dependency}`);
    }
  }

  if (!pkg.files) report('package.json must list what npm packs in "files"');
  for (const file of pkg.files ?? []) {
    if (!ALLOWED_FILES.has(file.replace(/\/$/, ''))) report(`"files" must not include ${file}`);
  }
  for (const file of ['LICENSE', 'README.md']) {
    if (!existsSync(join(dir, file))) report(`${file} is missing`);
  }

  if (isPlugin) {
    if (pkg.dependencies?.['@rushstack/heft'] || !pkg.peerDependencies?.['@rushstack/heft']) {
      report('@rushstack/heft must be a peer dependency, and not a dependency');
    }
    const schemas = join(dir, 'src/schemas');
    const files = existsSync(schemas) ? readdirSync(schemas).filter((f) => f.endsWith('.schema.json')) : [];
    if (files.length === 0) report('src/schemas has no options schema');
    for (const file of files) {
      const schema = readJson<Schema>(join(schemas, file));
      if (schema.additionalProperties !== false) report(`${file} must set additionalProperties to false`);
      for (const option of undescribed(schema)) report(`${file}: option ${option} has no description`);
    }
  }
  return problems;
}

if (import.meta.main) {
  const root = join(import.meta.dirname, '..');
  const problems = publishedPackages(root).flatMap((folder) => checkPackage(root, folder));
  for (const problem of problems) console.error(problem);
  process.exitCode = problems.length > 0 ? 1 : 0;
}
