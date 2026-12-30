# The catalog site

`site/` builds the site for `heftplugins.andrewconnell.com`: a home page with search and categories, and one page per plugin. It is its own npm package, outside the Rush workspace.

## Commands

In `site/`, on Node.js 22.22.2+ or 24.15.0+:

```bash
npm ci
npm run typecheck
npm test                           # unit tests
SITE_TEST=on npm run build         # the build that the browser tests need
npm run test:browser               # Playwright, against dist/
npm run preview                    # serve dist/ at http://127.0.0.1:4173
```

The browser tests need Chromium once: `npx playwright install chromium`.

## Where a plugin page comes from

A new plugin needs no change in `site/`. A package in `packages/` gets a page in the same way, at `/plugins/<folder name>/`, and needs no "Options" section.

| On the page | From |
| --- | --- |
| Name, summary, search keywords | `name`, `description` and `keywords` in `package.json` |
| Category | `category` in `package.json` |
| Text, `heft.json` snippet, options, examples | `README.md`, one section per `##` heading |
| Supported SPFx versions | The `SPFx … to …` item under "Supported versions" in `README.md` |
| Version and downloads | npm, when the site builds |
| Agent runbook, the last section, with buttons to copy the agent prompt and the runbook | `RUNBOOK.md`, without its title |
| `llms.txt`, which the agent prompt points to | `RUNBOOK.md` |
| `index.md` | `README.md`, with the version and the links that the page adds |

The README's line of links to the site is for people who come from npm. The page and its `index.md` have those links already, so the build leaves the line out.

The build fails, and names the file, when:

- the README has no "Install", "Configure", "Options" or "Supported versions" section
- an option in the JSON schema has no row in the options table
- the README does not start with a `# ` title
- "Supported versions" has no item such as "SPFx 1.22 to 1.24"
- the README or the runbook has Markdown that the site cannot show: HTML other than comments, images, footnotes, task lists, strikethrough, `---`, an entity such as `&mdash;`, or a relative link that is not written as `[text](address)`

The runbook's headings get ids that start with `runbook:`, because a README can have the same headings. Its section is `#page:runbook`.

This also covers a plugin that is not released yet, so a problem fails the pull request that brings it. Pull requests test the site only when a file in `site/` or a file that the site shows or imports changes, as `scripts/affected.mts` lists.

## Files for agents

The build writes these from the same data as the pages, so a new plugin needs no change here either.

| File | What it is |
| --- | --- |
| `/llms.txt` and `/index.md` | Every plugin by category: what it does, its page and its runbook |
| `/catalog.json` | The same plugins as data |
| `/plugins/<name>/index.md` | The plugin's page as Markdown |
| `/plugins/<name>/llms.txt` | The runbook, with a link to the README at the end |
| `/robots.txt` | Allows every crawler. `Content-Signal` allows search and answers, and not training |

Every page points to its Markdown and its runbook, in the head and in links that only agents see. Relative links in a README or a runbook become links to GitHub.

## When a plugin appears

This is the normal build. With `SITE_TEST=on`, the build does not ask npm and has a page for every plugin, so that the browser tests cover a new plugin before its release. Never deploy that build.

A plugin is on the site when people can install it. The build leaves it out when its version in `.release-please-manifest.json` is `0.0.0`, or when npm does not have it or has only a prerelease.

If npm does not answer, a released plugin stays on the site with the version from `package.json` and no downloads. Between the release and the first publish to npm, that can list a plugin that nobody can install yet.

## Deploy

`.github/workflows/site.yml` builds the site from `main` and publishes it to GitHub Pages:

- when a push to `main` changes the site or a file that it shows
- after a release, when every package is published and npm shows the new versions
- every day, for npm's versions and downloads
- by hand, from the Actions tab

npm can take some minutes to show a new version. After a release, `scripts/wait-for-npm.mts` waits for it, for up to 15 minutes. If npm takes longer, the site shows the new version after the next deployment. A build that finds no plugin on npm fails, so the site stays as it was.

The domain is a setting of the repository, under **Pages**, and a DNS record: a `CNAME` from `heftplugins.andrewconnell.com` to `andrewconnell.github.io`, without the Cloudflare proxy, so that GitHub can renew the certificate. Once GitHub has the certificate, turn on **Enforce HTTPS** there.

## Checks of the live site

`.github/workflows/site-checks.yml` runs on a schedule, and by hand:

- **Every day**, `site/tools/monitor.mts` checks that every page and its files for agents answer, that `http://` goes to `https://`, and that the certificate is good for more than 14 days. A failure opens the issue "The site check failed", and the next good run closes it. To check now, run `node site/tools/monitor.mts`
- **Every Monday**, [afdocs](https://afdocs.dev/) and [isitagentready.com](https://isitagentready.com/) report how well agents can read the site, in the job summary. Findings do not fail the run

GitHub turns off scheduled workflows in a public repository after 60 days without activity in it. Turn this one on again from the Actions tab.

GitHub Pages cannot answer with Markdown when a client asks for it with an `Accept` header, or send its own headers. Findings about those stay.

## Analytics

The deployed site has [Ahrefs Web Analytics](https://ahrefs.com/web-analytics), which sets no cookie. It counts page views, with the referrer, country, language, browser, device and screen size, and two events:

| Event | When |
| --- | --- |
| `site/copy_install_command` | Someone copies an install command. `plugin` says which one |
| `site/copy_agent_prompt` | Someone copies an agent prompt. `plugin` says which one |

Ahrefs would also report every click on a link and every form. The script tag turns both off.

Only a build with `SITE_ANALYTICS=on` has it, and only `site.yml` sets that. The key in `src/generate/page.ts` is the one for every site under `andrewconnell.com`. It is public. If you deploy a copy of this site, remove it.

This is about the site only. The plugins collect nothing: ADR [0002](adrs/0002-no-telemetry-or-install-scripts.md).

## How it works

1. `src/content/` turns the package files into typed data. `marked` parses the README at build time, so the browser gets no parser and no HTML from a README
1. `vite build` builds the client, and `vite build --ssr` the renderer
1. `tools/prerender.mts` writes each page as static HTML with its data beside it. React then takes over in the browser. Without JavaScript the pages read fully. The search, the theme button, the tabs and the copy buttons need it

The look and several components come from Zonekeeper's site. There are no screenshot tests, because each new plugin would change them.
