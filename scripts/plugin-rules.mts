import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { basename, join } from 'node:path';
import { checkTestProject } from './test-project.mts';

// Checks the rules in .claude/rules/PLUGIN.md that a script can test.
// Run it with `node scripts/plugin-rules.mts`.

const REPO = 'andrewconnell/heft-plugins';
const SITE_URL = 'https://heftplugins.andrewconnell.com/';
const INSTALL_SCRIPTS = ['preinstall', 'install', 'postinstall', 'prepare'];
const TELEMETRY = /applicationinsights|opentelemetry|monitor-opentelemetry|posthog|mixpanel|amplitude|sentry|segment\/analytics|google-analytics/i;
const ALLOWED_FILES = new Set(['lib', 'heft-plugin.json', 'README.md', 'RUNBOOK.md', 'LICENSE', 'package.json']);
/** A rig's config files, which Heft reads from this folder of the package. */
const RIG_FILES = 'profiles';
const REQUIRED_FILES = ['LICENSE', 'README.md'];
const PACKAGE_ROOTS = ['heft-plugins', 'packages'];
const DEPENDENCY_FIELDS = ['dependencies', 'optionalDependencies', 'peerDependencies'] as const;

/**
 * The category of every package that is not a Heft plugin, and of nothing
 * else. The root README and the site list it as a group of its own, after
 * the categories of the plugins. See ADR 0031.
 */
export const PACKAGE_GROUP = 'presets-and-tools';

/**
 * The site's categories, with the heading of each. A package names one in
 * its package.json: a plugin one of the first, a package that is not a
 * Heft plugin the last.
 */
export const CATEGORIES = {
  quality: 'Code quality',
  webpack: 'Webpack',
  configuration: 'Settings and secrets',
  'source-maps': 'Source maps',
  delivery: 'Packaging and deployment',
  testing: 'Testing',
  reporting: 'Reporting',
  [PACKAGE_GROUP]: 'Presets and tools',
} as const;

/** The categories that a Heft plugin can name. */
const PLUGIN_CATEGORIES = Object.keys(CATEGORIES).filter((category) => category !== PACKAGE_GROUP);

interface PackageJson {
  name?: string;
  category?: string;
  homepage?: string;
  main?: string;
  bin?: string | Record<string, string>;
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
  items?: Schema | Schema[];
  anyOf?: Schema[];
  oneOf?: Schema[];
  allOf?: Schema[];
  definitions?: Record<string, Schema>;
  $defs?: Record<string, Schema>;
  additionalProperties?: unknown;
}

interface Manifest {
  taskPlugins?: { optionsSchema?: string }[];
  lifecyclePlugins?: { optionsSchema?: string }[];
}

interface RushJson {
  projects: { projectFolder: string }[];
}

interface ReleaseConfig {
  packages: Record<string, { component?: string }>;
}

export function readJson<T>(path: string): T {
  // Rush allows comment lines in its files.
  return JSON.parse(readFileSync(path, 'utf8').replace(/^\s*\/\/.*$/gm, '')) as T;
}

/** The last part of the page's address: the folder name, without `-plugin` for a Heft plugin. */
export function pageSlug(folder: string): string {
  const name = basename(folder);
  return folder.startsWith('heft-plugins/') ? name.replace(/-plugin$/, '') : name;
}

/** The address of a package's page. */
export function pluginPage(slug: string): string {
  return `${SITE_URL}plugins/${slug}/`;
}

/**
 * The line near the top of a package's README that leads from npm to the
 * site. The site leaves it out, because its page has these links already.
 */
export function siteLinks(slug: string): string {
  const page = pluginPage(slug);
  return `[Documentation](${page}) · [Runbook for AI agents](${page}llms.txt) · [All plugins](${SITE_URL})`;
}

/** The first JSON block, without the indent it has inside a list. */
function heftSnippet(markdown: string): string | undefined {
  return /```json\n([\s\S]*?)```/.exec(markdown)?.[1]?.replace(/\s+/g, ' ').trim();
}

/** The package name without its scope, which release tags start with. */
function componentName(folder: string): string {
  return `${folder.startsWith('heft-plugins/') ? 'heft-' : ''}${basename(folder)}`;
}

/** Drops `./` and a trailing slash, so that `./lib/` equals `lib`. */
function plain(path: string): string {
  return path.replace(/^\.\//, '').replace(/\/$/, '');
}

/**
 * Every folder that holds a published package. It reads the disk and not
 * rush.json, so that a package cannot skip the checks by not being there.
 */
export function publishedPackages(root: string): string[] {
  return PACKAGE_ROOTS.filter((parent) => existsSync(join(root, parent))).flatMap((parent) =>
    readdirSync(join(root, parent))
      .sort()
      .map((name) => `${parent}/${name}`)
      .filter((folder) => existsSync(join(root, folder, 'package.json')))
  );
}

/** Returns one message for each file that should list a package and does not. */
export function checkRegistration(root: string): string[] {
  const { projects } = readJson<RushJson>(join(root, 'rush.json'));
  const config = readJson<ReleaseConfig>(join(root, 'release-please-config.json'));
  const versions = readJson<Record<string, string>>(join(root, '.release-please-manifest.json'));
  return publishedPackages(root).flatMap((folder) => {
    const problems: string[] = [];
    if (!projects.some((p) => p.projectFolder === folder)) {
      problems.push(`${folder}: is not a project in rush.json`);
    }
    const release = config.packages[folder];
    if (!release) {
      problems.push(`${folder}: is not in release-please-config.json`);
    } else if (release.component !== componentName(folder)) {
      problems.push(`${folder}: its component in release-please-config.json must be ${componentName(folder)}`);
    }
    if (!versions[folder]) {
      problems.push(`${folder}: is not in .release-please-manifest.json. A new package starts at 0.0.0`);
    }
    return problems;
  });
}

/** Options with no description, as dotted paths such as `rules.name`. */
function undescribed(schema: Schema, path: string[] = []): string[] {
  const parts = [
    ...[schema.items ?? []].flat(),
    ...(schema.anyOf ?? []),
    ...(schema.oneOf ?? []),
    ...(schema.allOf ?? []),
    ...Object.values(schema.definitions ?? {}),
    ...Object.values(schema.$defs ?? {}),
  ];
  const own = Object.entries(schema.properties ?? {}).flatMap(([name, option]) => {
    const here = [...path, name];
    return [...(option.description?.trim() ? [] : [here.join('.')]), ...undescribed(option, here)];
  });
  return [...parts.flatMap((part) => undescribed(part, path)), ...own];
}

/** Returns one message for each rule that the package in `folder` breaks. */
export function checkPackage(root: string, folder: string): string[] {
  const dir = join(root, folder);
  const pkg = readJson<PackageJson>(join(dir, 'package.json'));
  const problems: string[] = [];
  const report = (message: string): void => void problems.push(`${folder}: ${message}`);

  const isPlugin = folder.startsWith('heft-plugins/');
  const name = `@andrewconnell/${componentName(folder)}`;
  if (pkg.name !== name) report(`package.json name must be ${name}, not ${pkg.name}`);
  if (pkg.repository?.url !== `git+https://github.com/${REPO}.git`) {
    report(`package.json repository.url must point to ${REPO}`);
  }
  if (pkg.repository?.directory !== folder) report(`package.json repository.directory must be ${folder}`);

  for (const script of INSTALL_SCRIPTS) {
    if (pkg.scripts?.[script]) report(`package.json must not have the install script "${script}"`);
  }
  for (const field of DEPENDENCY_FIELDS) {
    for (const [dependency, version] of Object.entries(pkg[field] ?? {})) {
      // An alias such as "npm:other@1.0.0" names the real package.
      if (TELEMETRY.test(dependency) || TELEMETRY.test(version)) report(`${field} must not include telemetry: ${dependency}`);
    }
  }

  if (!pkg.files) report('package.json must list what npm packs in "files"');
  // An entry that starts with "!" leaves files out, which is always fine.
  const packed = (pkg.files ?? []).filter((file) => !file.startsWith('!'));
  for (const file of packed) {
    // Only a package in packages/ can be a rig. A plugin has no profiles.
    if (!isPlugin && plain(file) === RIG_FILES) continue;
    if (!ALLOWED_FILES.has(plain(file))) report(`"files" must not include ${file}`);
  }
  // npm packs these whatever "files" says.
  const entries = { main: pkg.main ? [pkg.main] : [], bin: [Object.values(pkg.bin ?? {})].flat() };
  if (typeof pkg.bin === 'string') entries.bin = [pkg.bin];
  for (const [field, paths] of Object.entries(entries)) {
    for (const path of paths) {
      if (!plain(path).startsWith('lib/')) report(`package.json ${field} must point into lib, not to ${path}`);
    }
  }
  const required = isPlugin ? [...REQUIRED_FILES, 'heft-plugin.json'] : REQUIRED_FILES;
  for (const file of required) {
    if (!existsSync(join(dir, file))) report(`${file} is missing`);
  }
  for (const file of ['README.md', 'RUNBOOK.md']) {
    if (existsSync(join(dir, file)) && /\bTODO\b/.test(readFileSync(join(dir, file), 'utf8'))) {
      report(`${file} still says TODO`);
    }
  }
  const [readme, runbook] = ['README.md', 'RUNBOOK.md'].map((file) =>
    existsSync(join(dir, file)) ? heftSnippet(readFileSync(join(dir, file), 'utf8')) : undefined
  );
  if (isPlugin && readme && runbook && readme !== runbook) {
    report('the heft.json snippets in README.md and RUNBOOK.md differ');
  }
  const license = join(dir, 'LICENSE');
  if (existsSync(license) && !/^Copyright \(c\) (\d{4}(-\d{4})? )?Andrew Connell\b/m.test(readFileSync(license, 'utf8'))) {
    report('LICENSE must name Andrew Connell as the copyright holder');
  }
  if (existsSync(join(dir, 'binding.gyp'))) report('binding.gyp makes npm run a build on install');
  if (!pkg.scripts?.test) report('package.json has no test script, so Rush would skip its tests');

  const slug = pageSlug(folder);
  if (pkg.homepage !== pluginPage(slug)) report(`package.json homepage must be ${pluginPage(slug)}`);
  const readmePath = join(dir, 'README.md');
  if (existsSync(readmePath)) {
    const text = readFileSync(readmePath, 'utf8');
    const [top = ''] = text.split(/^## /m);
    const links = siteLinks(slug);
    // The site removes this one paragraph, so it must find it.
    if (!top.includes(`\n\n${links}\n\n`) || text.split(links).length !== 2) {
      report(`README.md must have this line once, as a paragraph above its first section: ${links}`);
    }
  }
  if (isPlugin && !PLUGIN_CATEGORIES.includes(pkg.category ?? '')) {
    const reason = pkg.category === PACKAGE_GROUP ? `${PACKAGE_GROUP}, which is for the packages in packages/` : pkg.category;
    report(`package.json category must be one of ${PLUGIN_CATEGORIES.join(', ')}, not ${reason}`);
  }
  if (!isPlugin && pkg.category !== PACKAGE_GROUP) {
    report(`package.json category must be ${PACKAGE_GROUP}, not ${pkg.category}. The other categories are for Heft plugins`);
  }

  if (isPlugin) {
    if (
      pkg.dependencies?.['@rushstack/heft'] ||
      pkg.optionalDependencies?.['@rushstack/heft'] ||
      !pkg.peerDependencies?.['@rushstack/heft']
    ) {
      report('@rushstack/heft must be a peer dependency, and not a dependency');
    }
    if (pkg.files) {
      for (const file of ['lib', 'heft-plugin.json']) {
        if (!packed.map(plain).includes(file)) report(`"files" must include ${file}`);
      }
    }

    // Heft reads only the schemas that the manifest names. The build
    // copies them from src to lib.
    const path = join(dir, 'heft-plugin.json');
    const manifest = existsSync(path) ? readJson<Manifest>(path) : {};
    for (const plugin of [...(manifest.taskPlugins ?? []), ...(manifest.lifecyclePlugins ?? [])]) {
      if (!plugin.optionsSchema) {
        report('heft-plugin.json has a plugin with no optionsSchema');
        continue;
      }
      const file = plain(plugin.optionsSchema).replace(/^lib\//, 'src/');
      if (!existsSync(join(dir, file))) {
        report(`heft-plugin.json names a schema that does not exist: ${file}`);
        continue;
      }
      const schema = readJson<Schema>(join(dir, file));
      if (schema.additionalProperties !== false) report(`${file} must set additionalProperties to false`);
      for (const option of undescribed(schema)) report(`${file}: option ${option} has no description`);
    }
  }
  return problems;
}

if (import.meta.main) {
  const root = join(import.meta.dirname, '..');
  const problems = [
    ...checkRegistration(root),
    ...publishedPackages(root).flatMap((folder) => [
      ...checkPackage(root, folder),
      ...checkTestProject(root, folder),
    ]),
  ];
  for (const problem of problems) console.error(problem);
  process.exitCode = problems.length > 0 ? 1 : 0;
}
