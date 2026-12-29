import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

// Every remote action is pinned to a full commit SHA. A tag can be moved
// to different code, and a SHA cannot.

const ROOT = join(import.meta.dirname, '..');
const ROOTS = ['.github/workflows', '.github/actions'].map((dir) => join(ROOT, dir));

// Local actions (`./…`) and container images (`docker://…`) are not
// subject to the rule.
const EXEMPT = /^(?:\.\/|docker:\/\/)/;

// `owner/repo[/path]@<40 hex> # v<version>`: the comment keeps the
// release readable.
const PINNED = /^[\w.-]+\/[\w./-]+@[0-9a-f]{40} # v\d[\w.-]*$/;

function yamlFiles(dir: string): string[] {
  // A root that does not exist yet has nothing to check.
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { recursive: true, encoding: 'utf8' })
    .filter((f) => /\.ya?ml$/.test(f))
    .map((f) => join(dir, f));
}

interface Use {
  where: string;
  ref: string;
}

function usesLines(): Use[] {
  const found: Use[] = [];
  for (const file of ROOTS.flatMap(yamlFiles)) {
    readFileSync(file, 'utf8')
      .split('\n')
      .forEach((line, i) => {
        const m = /^\s*(?:-\s+)?uses:\s*(.+?)\s*$/.exec(line);
        if (m?.[1]) found.push({ where: `${file}:${i + 1}`, ref: m[1] });
      });
  }
  return found;
}

// So that the pin check cannot pass by finding nothing to check.
test('finds the workflows and composite actions to check', () => {
  assert.ok(yamlFiles(ROOTS[0]!).length >= 2);
  assert.ok(usesLines().length >= 6);
});

test('every remote action is pinned to a full commit SHA with a version comment', () => {
  const unpinned = usesLines()
    .filter((u) => !EXEMPT.test(u.ref) && !PINNED.test(u.ref))
    .map((u) => `${u.where}  ${u.ref}`);
  assert.deepEqual(unpinned, []);
});
