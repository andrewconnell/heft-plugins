# Shared groundwork Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Let #40 (build metrics) and #42 (`packages/jest-config-spfx`) reach the site and CI without each plugin branch editing shared scripts.

**Architecture:** Everything keys off `publishedPackages()`, which already lists `packages/`. Remove the places that then keep only `heft-plugins/`.

**Tech Stack:** Node.js `.mts` scripts with `node --test`, the site's Vitest, GitHub Actions.

**Spec:** `docs/superpowers/specs/issue-006-20261228-plugin-rollout-design.md`, phase 4

## Global Constraints

- `scripts/` has no dependencies
- Rules about Heft (manifest, options schema, Heft as a peer) apply only in `heft-plugins/`
- Plans never reach `main`: delete this file before the merge

## Review Focus

- A package with no `heft-plugin.json` in `packages/` gets a page, but a Heft plugin with none still fails
- The page address drops `-plugin` only for a Heft plugin
- A misspelled name given to `test-project.mts` fails with a message, and does not pass with nothing tested

## Task 1: Rules

**Files:** `scripts/plugin-rules.mts`, its test

**Produces:** `pageSlug(folder: string): string`; `CATEGORIES.testing = 'Testing'`, `CATEGORIES.reporting = 'Reporting'`

- [ ] Failing tests: slug of both kinds of folder; a package in `packages/` needs a homepage, README links, category and test project, and no manifest or Heft peer
- [ ] Move those checks out of `isPlugin`, run `node --test scripts/*.test.mts`

## Task 2: Test projects and CI

**Files:** `scripts/test-project.mts`, `scripts/affected.mts`, their tests, `.github/workflows/pull-request.yml`, `site.yml`

**Produces:** `findFolder(folders: string[], name: string): string`; the `plugins` output is a list of `{ folder, package }`

- [ ] Failing tests: folder lookup, unknown name, site affected by `packages/*/README.md`
- [ ] Implement, run the tests, `actionlint -shellcheck=` and zizmor

## Task 3: Site

**Files:** `site/src/content/catalog.ts`, `site/test/catalog.test.ts`

- [ ] Failing tests: a package in `packages/` with no manifest and no Options section loads with slug `jest-config-spfx`; a Heft plugin with no manifest fails
- [ ] Implement, run typecheck, unit tests, build and browser tests

## Task 4: Docs

**Files:** `PLUGIN.md`, `CLAUDE.md`, `docs/site.md`, `test-projects/README.md`, `templates/README.md`

- [ ] Say what applies to packages in `packages/`
