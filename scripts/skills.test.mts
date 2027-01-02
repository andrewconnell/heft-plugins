import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { checkSkills, readSkill } from './skills.mts';

const ROOT = join(import.meta.dirname, '..');
const NAME = 'spfx-heft-plugins';
const REAL = readFileSync(join(ROOT, 'skills', NAME, 'SKILL.md'), 'utf8');

/** Checks a repo with one plugin, `one`, and this text as its only skill. */
function problemsWith(skill: string | undefined, { name = NAME, readme = '[skill](skills/README.md)', guide = `skills/${name}/SKILL.md` } = {}): string[] {
  const root = mkdtempSync(join(tmpdir(), 'skills-'));
  try {
    const folder = 'heft-plugins/one-plugin';
    mkdirSync(join(root, folder), { recursive: true });
    writeFileSync(join(root, folder, 'package.json'), JSON.stringify({ name: '@andrewconnell/heft-one-plugin' }));
    mkdirSync(join(root, 'skills', name), { recursive: true });
    if (skill !== undefined) writeFileSync(join(root, 'skills', name, 'SKILL.md'), skill);
    writeFileSync(join(root, 'skills/README.md'), guide);
    writeFileSync(join(root, 'README.md'), readme);
    return checkSkills(root);
  } finally {
    rmSync(root, { recursive: true });
  }
}

/** The real skill with one part replaced, which must be there to replace. */
function changed(from: string | RegExp, to: string): string {
  const text = REAL.replace(from, to);
  assert.notEqual(text, REAL, `the skill no longer has ${from}`);
  return text;
}

test('the skills of this repo meet the rules', () => {
  assert.deepEqual(checkSkills(ROOT), []);
});

test('accepts the skill in a repo of its own', () => {
  assert.deepEqual(problemsWith(REAL), []);
});

test('reads the frontmatter and the body', () => {
  const skill = readSkill('---\nname: a\ndescription: Does b: and c\nmetadata:\n  version: "1"\n---\n# Title\n');
  assert.deepEqual(skill, { fields: { name: 'a', description: 'Does b: and c', metadata: '' }, body: '# Title\n' });
  assert.equal(readSkill('# Title\n'), undefined);
  assert.equal(readSkill('---\nnot a field\n---\n'), undefined);
});

test('rejects a folder without a SKILL.md', () => {
  assert.deepEqual(problemsWith(undefined), [`skills/${NAME}/SKILL.md is missing`]);
});

test('rejects a skill without frontmatter', () => {
  assert.match(problemsWith(REAL.replace(/^---\n[\s\S]*?\n---\n/, '')).join('\n'), /must start with frontmatter/);
});

test('rejects a name that is not the folder, and a name that the format does not allow', () => {
  assert.match(problemsWith(REAL, { name: 'other-name' }).join('\n'), /"name" must be the folder's name, other-name/);
  assert.match(problemsWith(changed(`name: ${NAME}`, 'name: Bad_Name'), { name: 'Bad_Name' }).join('\n'), /lowercase letters, digits and single dashes/);
});

test('rejects a description that is missing, too long or not plain text', () => {
  assert.match(problemsWith(changed(/^description: .*$/m, 'description:')).join('\n'), /"description" must be plain text on one line/);
  assert.match(problemsWith(changed(/^description: .*$/m, 'description: >-')).join('\n'), /"description" must be plain text on one line/);
  assert.match(problemsWith(changed(/^description: .*$/m, `description: ${'a'.repeat(1025)}`)).join('\n'), /has 1025 characters/);
  assert.match(problemsWith(changed(/^description: /m, 'description: <b> ')).join('\n'), /must have no "<" or ">"/);
});

test('rejects a field that is not in the format', () => {
  assert.match(problemsWith(changed('license: MIT', 'version: 1')).join('\n'), /"version" is not a field of the Agent Skills format/);
});

test('rejects a skill that does not name the catalog or where the runbooks are', () => {
  for (const address of ['/catalog.json', 'andrewconnell.com/llms.txt', '/plugins/<slug>/llms.txt']) {
    assert.match(problemsWith(changed(address, '/gone')).join('\n'), new RegExp(`must name https://heftplugins.*${address.replace(/[.<>/]/g, '\\$&')}`), address);
  }
});

test('rejects a skill that drops a rule for the agent', () => {
  for (const [text, message] of [
    ['"Check first"', 'name the "Check first" part'],
    ['"Ask the person first"', 'name the "Ask the person first" part'],
    ['Never merge', 'say "Never merge"'],
    ['**No plugin fits:**', 'when no plugin fits'],
    ['the catalog cannot be reached', 'when the catalog cannot be reached'],
    ['the runbook cannot be read', 'when the runbook cannot be read'],
  ] as const) {
    assert.ok(problemsWith(changed(text, 'x')).join('\n').includes(message), text);
  }
});

test('rejects a skill with its own copy of a plugin or of an install step', () => {
  for (const copy of [
    '@andrewconnell/heft-one-plugin',
    // a package that is not in this repo, or not yet
    '@andrewconnell/jest-config-other',
    'heft-later-plugin',
    'https://heftplugins.andrewconnell.com/plugins/one/llms.txt',
    'npm install --save-dev something',
  ]) {
    assert.match(problemsWith(`${REAL}\nUse ${copy} for styles.\n`).join('\n'), /must not name a plugin or how to install one/, copy);
  }
});

test('rejects a repo whose README files do not lead to the skill', () => {
  assert.deepEqual(problemsWith(REAL, { readme: '# Plugins' }), ['README.md: must link to skills/README.md']);
  assert.deepEqual(problemsWith(REAL, { guide: '# Skills' }), [`skills/README.md: must name skills/${NAME}/SKILL.md`]);
});
