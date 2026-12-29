# Site catalog Implementation Plan

> **For agentic workers:** Execute with superpowers:executing-plans. One fresh reviewer at the end.

**Goal:** A static site in `site/` with a searchable catalog and one page per published plugin, generated from the package files.

**Architecture:** Zonekeeper's stack (Vite, React, Tailwind, prerender, Playwright) outside the Rush workspace. A Node loader turns each package into typed data. The build renders every page to static HTML with its data as JSON beside it, and one client bundle hydrates it. README Markdown is parsed at build time into plain data, so the browser gets no parser and no raw HTML.

**Spec:** `docs/superpowers/specs/issue-006-20261228-plugin-rollout-design.md`, "Site"

## Global Constraints

- Everything about a plugin comes from its `package.json`, README, options schema and `RUNBOOK.md`. Nothing about one plugin is written in `site/`
- A plugin appears when it is published: version `0.0.0`, an npm 404 or only a prerelease on npm leaves it out. Any other failed npm request leaves only the numbers out
- Fits phones, light and dark mode, and reads fully without JavaScript
- No analytics (#19), root `llms.txt`, Markdown pages or JSON catalog (#18), and no deployment (#19)
- `lib/` is ignored by git in this repo, so browser code goes in `site/src/browser/`

## Review Focus

- A README with raw HTML, relative links, or a pipe inside a table cell
- An empty catalog, which is the true state until the first release
- npm slow or down during a build
- A search with several words, capitals or no result, and a `?q=` link
- A plugin README that lacks a section the page expects

### Task 1: Markdown to data

`site/src/content/markdown.ts`: `parseMarkdown(text: string, base: { blob: string; raw: string }): Block[]`. `Block` is heading (with slug id), paragraph, code, list or table. `Inline` is text, code, strong, em or link. Relative links become GitHub links. An unknown shape throws, and names the file.

### Task 2: The catalog

`site/src/content/catalog.ts`: `loadCatalog(root: string, npm: NpmLookup): Promise<Plugin[]>`, and `site/src/content/npm.ts`: `lookUp(name: string, fetch): Promise<NpmResult>`, where `NpmResult` is `{ state: 'published'; version; downloads? } | { state: 'missing' } | { state: 'unknown' }`. `SITE_NPM=off` makes every answer `unknown`, for tests and offline work.

### Task 3: Pages

`Home` (search, category filter), `PluginPage`, `NotFound`, shared header and footer. `filterPlugins(plugins, query, category)` is a pure function.

### Task 4: Build

`site/tools/prerender.mts` writes `index.html`, `plugins/<name>/index.html`, `plugins/<name>/llms.txt` (the runbook, because the page's agent prompt points there), `404.html`, `sitemap.xml` and `robots.txt`.

### Task 5: Browser tests, CI and docs

Playwright at desktop and phone width: search, filter, theme, copy, no JavaScript, no horizontal overflow, axe in both themes. No screenshot baselines, because every new plugin would change them. A `site` job in `pull-request.yml` that `checks` needs. `docs/site.md`, CLAUDE.md, ADR 0007 (Proposed).
