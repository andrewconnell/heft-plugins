# The catalog site

`site/` builds the site for `heftplugins.andrewconnell.com`: a home page with search and categories, and one page per plugin. It is its own npm package, outside the Rush workspace.

## Commands

In `site/`, on Node.js 22.22.2+ or 24.15.0+:

```bash
npm ci
npm run typecheck
npm test                           # unit tests
SITE_NPM=off npm run build         # build into dist/ without asking npm
npm run test:browser               # Playwright, against dist/
npm run preview                    # serve dist/ at http://127.0.0.1:4173
```

The browser tests need Chromium once: `npx playwright install chromium`.

## Where a plugin page comes from

A new plugin needs no change in `site/`.

| On the page | From |
| --- | --- |
| Name, summary, search keywords | `name`, `description` and `keywords` in `package.json` |
| Category | `category` in `package.json` |
| Text, `heft.json` snippet, options, examples | `README.md`, one section per `##` heading |
| Supported SPFx versions | The `SPFx … to …` item under "Supported versions" in `README.md` |
| Version and downloads | npm, when the site builds |
| `llms.txt`, which the agent prompt points to | `RUNBOOK.md` |

The build fails, and names the file, when:

- the README has no "Install", "Configure", "Options" or "Supported versions" section
- an option in the JSON schema has no row in the options table
- the README has HTML or an image. The site shows neither. Comments are fine

## When a plugin appears

A plugin is on the site when people can install it. The build leaves it out when its version in `.release-please-manifest.json` is `0.0.0`, or when npm does not have it or has only a prerelease.

If npm does not answer, the page shows the version from `package.json` and no downloads.

## How it works

1. `src/content/` turns the package files into typed data. `marked` parses the README at build time, so the browser gets no parser and no HTML from a README
1. `vite build` builds the client, and `vite build --ssr` the renderer
1. `tools/prerender.mts` writes each page as static HTML with its data beside it. React then takes over in the browser. Without JavaScript, everything but the search and the theme button works

The look and several components come from Zonekeeper's site. There are no screenshot tests, because each new plugin would change them.
