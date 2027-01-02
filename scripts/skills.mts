import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { publishedPackages, readJson } from './plugin-rules.mts';

// Checks the agent skills in skills/. skills.test.mts runs it on every
// pull request. See ADR 0028.
//
//   node scripts/skills.mts

const SITE = 'https://heftplugins.andrewconnell.com';
/** The addresses that a skill reads at run time, in place of its own list. */
const CATALOGS = [`${SITE}/catalog.json`, `${SITE}/llms.txt`];
const RUNBOOK = `${SITE}/plugins/<slug>/llms.txt`;
/** The fields of the Agent Skills format. */
const FIELDS = ['name', 'description', 'license', 'compatibility', 'metadata', 'allowed-tools'];
/** What a skill must say, whatever its words around it. */
const RULES: [RegExp, string][] = [
  [/"Check first"/, 'name the "Check first" part of a runbook'],
  [/"Ask the person first"/, 'name the "Ask the person first" part of a runbook'],
  [/Never merge/, 'say "Never merge"'],
  [/\*\*No plugin fits:\*\*/, 'say what to do when no plugin fits'],
  [/the catalog cannot be reached/, 'say what to do when the catalog cannot be reached'],
  [/the runbook cannot be read/, 'say what to do when the runbook cannot be read'],
];

export interface Skill {
  /** The top-level fields of the frontmatter, as text. */
  fields: Record<string, string>;
  body: string;
}

/**
 * Reads the frontmatter of a SKILL.md. It knows only `key: value` on one
 * line, and lines indented under a key, which is all that a skill here
 * needs. The scripts have no YAML parser to install.
 */
export function readSkill(text: string): Skill | undefined {
  const match = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(text);
  if (!match) return undefined;
  const fields: Record<string, string> = {};
  for (const line of match[1]!.split('\n')) {
    if (/^\s/.test(line) || line === '') continue;
    const field = /^([A-Za-z-]+):(?: (.*))?$/.exec(line);
    if (!field) return undefined;
    fields[field[1]!] = (field[2] ?? '').trim();
  }
  return { fields, body: match[2]! };
}

/** Returns one message for each problem in `skills/<name>/SKILL.md`. */
export function checkSkill(root: string, name: string): string[] {
  const file = `skills/${name}/SKILL.md`;
  if (!existsSync(join(root, file))) return [`${file} is missing`];
  const text = readFileSync(join(root, file), 'utf8');
  const skill = readSkill(text);
  if (!skill) return [`${file}: must start with frontmatter between two "---" lines, with one "key: value" per line`];
  const { fields, body } = skill;
  const problems: string[] = [];
  const problem = (message: string): number => problems.push(`${file}: ${message}`);

  for (const field of Object.keys(fields)) {
    if (!FIELDS.includes(field)) problem(`"${field}" is not a field of the Agent Skills format`);
  }
  if (fields.name !== name) problem(`"name" must be the folder's name, ${name}`);
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(name) || name.length > 64) {
    problem('the name must be lowercase letters, digits and single dashes, and 64 characters or fewer');
  }
  const description = fields.description ?? '';
  // a quote or a block marker would be part of the text in this reader
  if (description === '' || /^["'|>]/.test(description)) problem('"description" must be plain text on one line');
  if (description.length > 1024) problem(`"description" has ${description.length} characters, and the format allows 1024`);
  if (/[<>]/.test(description)) problem('"description" must have no "<" or ">"');

  for (const address of [...CATALOGS, RUNBOOK]) {
    if (!body.includes(address)) problem(`must name ${address}`);
  }
  for (const [pattern, what] of RULES) {
    if (!pattern.test(body)) problem(`must ${what}`);
  }

  // The plugins change, so a skill reads them from the site and never
  // carries its own copy.
  const names = publishedPackages(root).map((folder) => readJson<{ name: string }>(join(root, folder, 'package.json')).name);
  const copies = new Set([
    ...names.filter((packageName) => text.includes(packageName)),
    ...(text.match(/@andrewconnell\/[a-z0-9-]+/g) ?? []),
    ...(text.match(/\bheft-[a-z0-9-]+-plugin\b/g) ?? []),
    ...(text.match(/\/plugins\/(?!<slug>\/)[^\s`)]*/g) ?? []),
    ...(text.match(/\bnpm (install|i|add)\b.*/g) ?? []),
  ]);
  for (const copy of copies) problem(`must not name a plugin or how to install one, but has "${copy}". The catalog and the runbook say that`);
  return problems;
}

/** Checks every skill, and that the README of the repo leads to them. */
export function checkSkills(root: string): string[] {
  const dir = join(root, 'skills');
  if (!existsSync(dir)) return ['skills/ is missing'];
  const names = readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();
  const problems = names.flatMap((name) => checkSkill(root, name));
  const readme = existsSync(join(root, 'README.md')) ? readFileSync(join(root, 'README.md'), 'utf8') : '';
  const guide = existsSync(join(dir, 'README.md')) ? readFileSync(join(dir, 'README.md'), 'utf8') : undefined;
  if (guide === undefined) problems.push('skills/README.md is missing');
  if (!readme.includes('](skills/README.md)')) problems.push('README.md: must link to skills/README.md');
  for (const name of names) {
    if (guide !== undefined && !guide.includes(`skills/${name}/SKILL.md`)) problems.push(`skills/README.md: must name skills/${name}/SKILL.md`);
  }
  return problems;
}

if (import.meta.main) {
  const problems = checkSkills(join(import.meta.dirname, '..'));
  for (const problem of problems) console.error(problem);
  if (problems.length > 0) process.exit(1);
  console.log('The skills meet the rules.');
}
