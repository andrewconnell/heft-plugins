import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

// Guards for the workflows that scan the live site with Agentic
// Rollcall. Each of these can break without an error: a scan that never
// starts, one that gates, or an afdocs sample that looks like a full
// audit.

const WORKFLOWS = resolve(import.meta.dirname, '../.github/workflows');
const SITE = 'https://heftplugins.andrewconnell.com/';
const DEPLOY = 'site.yml';
const SCANS = ['site-scan-scanners.yml', 'site-scan-rollcall.yml'];

// These tests run with no packages installed, so they read the
// workflows as text.
const read = (file: string) => readFileSync(join(WORKFLOWS, file), 'utf8');
/** One job, from its name to the next job or the end. */
const job = (file: string, name: string) => read(file).match(new RegExp(`^  ${name}:\\n(?:(?:    .*)?\\n|  #.*\\n)*`, 'm'))?.[0] ?? '';
/** The step that has this text, without the steps around it. */
const step = (file: string, text: string) => read(file).split(/^      (?=- name: )/m).find((part) => part.includes(text))!;
const action = (file: string) => step(file, 'uses: andrewconnell/agentic-rollcall@');

test('both scans run once a month, and have no schedule of their own', () => {
  const monthly = read('site-scan-monthly.yml');
  assert.deepEqual(monthly.match(/cron: .*/g), ["cron: '17 14 1 * *'"]);
  for (const file of SCANS) {
    assert.ok(monthly.includes(`uses: ./.github/workflows/${file}`), file);
    assert.ok(!read(file).includes('schedule:'), file);
  }
});

test('the own scanner runs after a push deploys the site', () => {
  const scan = job(DEPLOY, 'scan');
  assert.match(scan, /^    uses: \.\/\.github\/workflows\/site-scan-rollcall\.yml$/m);
  assert.match(scan, /^    needs: deploy$/m);
  assert.match(scan, /^    if: github\.event_name == 'push'$/m);
});

test('each scan runs its own scanners and never gates', () => {
  assert.match(action('site-scan-scanners.yml'), /^ +scanners: isitagentready,isagentready,afdocs$/m);
  assert.match(action('site-scan-rollcall.yml'), /^ +scanners: rollcall$/m);
  for (const file of SCANS) assert.ok(!action(file).includes('fail-on:'), file);
});

// Runs the step that lists the pages, with a curl that prints `sitemap`.
function listPages(sitemap: string) {
  const dir = mkdtempSync(join(tmpdir(), 'site-scans-'));
  writeFileSync(join(dir, 'sitemap.xml'), sitemap);
  writeFileSync(join(dir, 'curl'), `#!/bin/sh\ncat '${dir}/sitemap.xml'\n`);
  chmodSync(join(dir, 'curl'), 0o755);
  const output = join(dir, 'output');
  writeFileSync(output, '');
  const script = step('site-scan-scanners.yml', 'id: pages').split('run: |\n')[1]!.replace(/^ {10}/gm, '');
  const { status } = spawnSync('bash', ['-eo', 'pipefail', '-c', script], {
    cwd: dir,
    env: { ...process.env, PATH: `${dir}:${process.env.PATH}`, URL: SITE, GITHUB_OUTPUT: output },
  });
  return { status, output: readFileSync(output, 'utf8'), config: () => readFileSync(join(dir, 'afdocs-config.yml'), 'utf8') };
}

test('afdocs gets every page in the sitemap', () => {
  const { status, output, config } = listPages(
    `<urlset><url><loc>${SITE}</loc></url><url><loc>${SITE}a/</loc><lastmod>2027-01-01</lastmod></url>\n<url><loc>${SITE}b/</loc></url></urlset>`,
  );
  assert.equal(status, 0);
  assert.equal(output, 'config=afdocs-config.yml\n');
  assert.equal(config(), `url: "${SITE}"\npages:\n  - "${SITE}"\n  - "${SITE}a/"\n  - "${SITE}b/"\noptions:\n  maxLinksToTest: 2000\n`);
  assert.ok(action('site-scan-scanners.yml').includes('afdocs-config: ${{ steps.pages.outputs.config }}'));
});

test('a sitemap without pages fails the job, so a sample never passes for the whole site', () => {
  const { status, output } = listPages('<html>not a sitemap</html>');
  assert.notEqual(status, 0);
  assert.equal(output, '');
});

test('a scan of another URL does not get the pages of this site', () => {
  assert.ok(step('site-scan-scanners.yml', 'id: pages').includes(`if: steps.site.outputs.up == 'true' && env.URL == '${SITE}'\n`));
});
