# Point the npm packages to their site pages: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Someone who finds a plugin on npm reaches its page, its runbook and the other plugins.

**Architecture:** `scripts/plugin-rules.mts` owns the exact links line and the page address, and checks both in every plugin. The site imports the same function and removes that line from the README before it makes the page and `index.md`, which already have those links.

**Spec:** https://github.com/andrewconnell/heft-plugins/issues/73

## Global Constraints

- `homepage` is `https://heftplugins.andrewconnell.com/plugins/<name>/`. `repository` and `bugs` stay on GitHub
- The runbook link is `<page>llms.txt`, which #72 keeps
- The rule covers `heft-plugins/` only. Packages in `packages/` have no page
- The pull request title starts with `fix`, so that both packages release. Do not merge before #19 is closed

## Review Focus

- A README with the links below its first section, or with links to another plugin: the check reports it
- A plugin whose name has several dashes: the address uses the folder name without `-plugin`
- The site's address changes in one place only: a site test fails

## Task 1: the rule

**Files:** `scripts/plugin-rules.mts`, `scripts/plugin-rules.test.mts`, both plugins' and the template's `package.json` and `README.md`, `.claude/rules/PLUGIN.md`

**Produces:** `pluginPage(slug: string): string` and `siteLinks(slug: string): string`

- [ ] Add failing cases: a GitHub homepage, a README without the links, links below the first section, links to another plugin
- [ ] Implement, and update the packages, the template and `PLUGIN.md`
- [ ] Review the READMEs for a first reader on npm: say early that the project must build with Heft (SPFx 1.22 or later), and what a working build prints
- [ ] `node --test scripts/*.test.mts` and `node scripts/plugin-rules.mts` pass

## Task 2: the site

**Files:** `site/src/content/catalog.ts`, `site/test/catalog.test.ts`, `docs/site.md`

- [ ] Add failing tests: neither `intro` nor `readme` has the links line, and `pluginPage(slug)` equals the site's `pageUrl(slug)`
- [ ] Remove the line in `loadPlugin`, and describe it in `docs/site.md`
- [ ] Unit tests, type check, build and browser tests pass

## Task 3: proof

- [ ] The packed packages have the new homepage and README, and every README link answers, apart from those to the site while #19 is open
- [ ] Delete this plan as the last step before the merge
