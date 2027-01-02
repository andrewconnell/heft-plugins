import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { parseArgs } from 'node:util';
import { findPlugin, readCatalog, type Catalog, type CatalogPlugin } from './catalog.js';
import { diffLines } from './diff.js';
import { HEFT_JSON, packagesOf, planHeftJson, SetupError, type Plan } from './heftJson.js';

const RIG = '@microsoft/spfx-web-build-rig';

/** What the command needs from the computer, so that a test can stand in for it. */
export interface Environment {
  /** The folder of the SPFx project. */
  cwd: string;
  log(text: string): void;
  error(text: string): void;
  /** Asks a yes-or-no question. `undefined` when nobody is there to answer. */
  confirm: ((question: string) => Promise<boolean>) | undefined;
  /** Installs packages as devDependencies, and returns npm's exit code. */
  install(packages: string[], cwd: string): number;
  /** The plugins that the command knows. The default is the list in this package. */
  catalog?: Catalog;
}

interface PackageJson {
  dependencies?: Record<string, unknown>;
  devDependencies?: Record<string, unknown>;
}

export function usage(catalog: Catalog): string {
  return [
    'Usage: npx @andrewconnell/heft-plugins add <plugin> [--yes]',
    '',
    'Installs a Heft plugin in a SharePoint Framework project, and adds it to config/heft.json.',
    'Run it in the folder of the project. It shows the change and asks before it makes it.',
    '',
    '  <plugin>    the name of a plugin, such as stylelint',
    '  --yes, -y   make the change without asking',
    '  --help, -h  show this text',
    '',
    `Plugins: ${Object.keys(catalog).join(', ')}`,
    'What each one does: https://heftplugins.andrewconnell.com/',
  ].join('\n');
}

function readText(cwd: string, file: string): string | undefined {
  const path = join(cwd, file);
  if (!existsSync(path)) return undefined;
  try {
    return readFileSync(path, 'utf8');
  } catch (error) {
    throw new SetupError(
      `${file} cannot be read: ${(error as Error).message}. Check that it is a file that you may read, then run the command again.`
    );
  }
}

function readPackageJson(cwd: string): PackageJson {
  const text = readText(cwd, 'package.json');
  if (text === undefined) {
    throw new SetupError(`There is no package.json in ${cwd}. Run the command in the folder of the SPFx project.`);
  }
  try {
    const json: unknown = JSON.parse(text);
    if (typeof json !== 'object' || json === null || Array.isArray(json)) throw new Error('it must hold a JSON object');
    return json as PackageJson;
  } catch (error) {
    throw new SetupError(`package.json cannot be read: ${(error as Error).message}. Fix the file, then run the command again.`);
  }
}

function lists(pkg: PackageJson, name: string): boolean {
  return [pkg.dependencies, pkg.devDependencies].some(
    (field) => typeof field === 'object' && field !== null && Object.hasOwn(field, name)
  );
}

function parse(args: string[], catalog: Catalog): { plugin?: CatalogPlugin; yes: boolean; help: boolean } {
  let parsed;
  try {
    parsed = parseArgs({
      args,
      allowPositionals: true,
      options: { yes: { type: 'boolean', short: 'y' }, help: { type: 'boolean', short: 'h' } },
    });
  } catch (error) {
    // Node.js adds advice about `--` that does not apply here.
    const [problem] = (error as Error).message.split('. ');
    throw new SetupError(`${problem!.replace(/\.$/, '')}.\n\n${usage(catalog)}`);
  }
  const { values, positionals } = parsed;
  if (values.help) return { yes: false, help: true };
  const [command, name, ...extra] = positionals;
  if (command !== 'add') {
    throw new SetupError(`${command === undefined ? 'The command is missing' : `"${command}" is not a command`}. Use "add".\n\n${usage(catalog)}`);
  }
  if (name === undefined) throw new SetupError(`"add" needs the name of a plugin.\n\n${usage(catalog)}`);
  if (extra.length > 0) {
    throw new SetupError(`"add" takes one plugin, and got ${extra.length + 1}. Run the command once for each plugin.`);
  }
  const plugin = findPlugin(catalog, name);
  if (!plugin) throw new SetupError(`There is no plugin "${name}". Use one of: ${Object.keys(catalog).join(', ')}`);
  return { plugin, yes: values.yes === true, help: false };
}

function describe(plan: Plan, current: string | undefined, install: string[]): string[] {
  const lines: string[] = [];
  if (install.length > 0) lines.push('This runs:', '', `  npm install --save-dev ${install.join(' ')}`, '');
  if (plan.changed) {
    lines.push(plan.created ? `This creates ${HEFT_JSON}:` : `This changes ${HEFT_JSON}:`, '', diffLines(current ?? '', plan.text), '');
  }
  return lines;
}

async function add(plugin: CatalogPlugin, yes: boolean, env: Environment): Promise<number> {
  const pkg = readPackageJson(env.cwd);
  const current = readText(env.cwd, HEFT_JSON);
  const plan = planHeftJson(current, plugin);
  if (plan.created && !lists(pkg, RIG)) {
    throw new SetupError(
      `package.json does not list ${RIG}, so the project does not build with Heft as new projects do from SPFx 1.22 on. ` +
        'A project that builds with gulp cannot use the plugins. If the project has its own Heft setup, ' +
        `create ${HEFT_JSON} first, then run the command again.`
    );
  }
  const install = packagesOf(plugin).filter((name) => !lists(pkg, name));

  if (install.length === 0 && !plan.changed) {
    env.log(`${plugin.package} is already in package.json and in ${HEFT_JSON}. Nothing to do.`);
    return 0;
  }

  for (const line of describe(plan, current, install)) env.log(line);
  if (!yes) {
    if (!env.confirm) {
      throw new SetupError('Nobody can answer the question here, so nothing was changed. Run the command again with --yes to make the change.');
    }
    if (!(await env.confirm('Make this change? (y/N) '))) {
      env.log('Nothing was changed.');
      return 0;
    }
  }

  if (install.length > 0) {
    const status = env.install(install, env.cwd);
    if (status !== 0) {
      throw new SetupError(
        `npm could not install ${install.join(' and ')} (exit code ${status}), so ${HEFT_JSON} was not changed. ` +
          "See npm's message above. Then run the command again."
      );
    }
  }
  if (plan.changed) {
    const path = join(env.cwd, HEFT_JSON);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, plan.text);
  }

  env.log(`Added ${plugin.package}${plan.changed ? ` to ${HEFT_JSON}` : ''}.`);
  env.log(`Its options and examples: ${plugin.homepage}`);
  env.log('To see it work, run: npx heft build --clean');
  return 0;
}

/** Runs the command, and returns its exit code. */
export async function run(args: string[], env: Environment): Promise<number> {
  try {
    const catalog = env.catalog ?? readCatalog();
    const { plugin, yes, help } = parse(args, catalog);
    if (help || !plugin) {
      env.log(usage(catalog));
      return 0;
    }
    return await add(plugin, yes, env);
  } catch (error) {
    if (!(error instanceof SetupError)) throw error;
    env.error(error.message);
    return 1;
  }
}
