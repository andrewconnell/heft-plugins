# The catalog site

`site/` builds the site for `heftplugins.andrewconnell.com`: a home page with search and categories, one page per plugin, and three pages about the site. It is its own npm package, outside the Rush workspace.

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

The browser tests need Chromium once: `npx playwright install chromium`. The first test or build on a computer also downloads Chroma, which colors the code, to `site/.build/`.

## Where a plugin page comes from

A new plugin needs no change in `site/`. A package in `packages/` gets a page in the same way, at `/plugins/<folder name>/`, and needs no "Options" section.

The home page lists the packages of `packages/` apart from the plugins: under their own heading, "Presets and tools", below the plugins, with their own filter after the categories of the plugins. They are the packages whose `category` is `presets-and-tools`, and `scripts/plugin-rules.mts` checks that these are the packages of `packages/` and no others ([ADR 0031](adrs/0031-packages-that-are-not-plugins-share-one-category.md)). The search covers both lists, and the line above the cards counts them apart: "20 plugins and 1 preset or tool".

| On the page | From |
| --- | --- |
| Name, summary, search keywords | `name`, `description` and `keywords` in `package.json` |
| Name on the home page's cards, above the package name | The folder name, with each word capitalized. Words such as "CSP" and "SPFx" are listed in `WORDS` in `site/src/content/site.ts` |
| Category, or the group "Presets and tools" | `category` in `package.json` |
| Text, `heft.json` snippet, options, examples | `README.md`, one section per `##` heading |
| Supported SPFx versions | The `SPFx … to …` item under "Supported versions" in `README.md` |
| Steps, on the page and in its structured data | The `## Steps` section of `RUNBOOK.md` |
| Questions and answers, on the page and in its structured data | The `## FAQ` section of `README.md` |
| Version and downloads | npm, when the site builds |
| Agent runbook, the last section, with buttons to copy the agent prompt and the runbook | `RUNBOOK.md`, without its title |
| `llms.txt`, which the agent prompt points to | `RUNBOOK.md` |
| `index.md` | `README.md`, with the facts, the install command and the agent prompt that the page adds, then `RUNBOOK.md` as the last section |

The README's line of links to the site is for people who come from npm. The page and its `index.md` have those links already, so the build leaves the line out.

The build fails, and names the file, when:

- the README has no "Install", "Configure", "Options" or "Supported versions" section
- an option in the JSON schema has no row in the options table
- the README does not start with a `# ` title
- "Supported versions" has no item such as "SPFx 1.22 to 1.24"
- `RUNBOOK.md` has no "Steps" section with a numbered list, or its title does not start with `# Runbook: `
- the "FAQ" section has anything but `### ` questions that end with `?`, each with an answer of paragraphs only
- a code block has a language that Chroma does not know. Use one that it knows, or `text`
- the README or the runbook has Markdown that the site cannot show: HTML other than comments, images, footnotes, task lists, strikethrough, `---`, an entity such as `&mdash;`, or a relative link that is not written as `[text](address)`

The runbook's headings get ids that start with `runbook:`, because a README can have the same headings. Its section is `#page:runbook`.

This also covers a plugin that is not released yet, so a problem fails the pull request that brings it. Pull requests test the site only when a file in `site/` or a file that the site shows or imports changes, as `scripts/affected.mts` lists.

## About, contact and privacy pages

`/about/`, `/contact/` and `/privacy/` say who is behind the site, where to ask, and what the site and the plugins record. Every page's footer links to them, and each is in the sitemap and in `llms.txt`, with an `index.md` beside it.

| Part | Where |
| --- | --- |
| Text | `site/content/pages/<name>.md`: a `# ` title, then sections with `## ` headings. It can use the Markdown that a README can |
| Description, footer label and schema.org type | `TEXT_PAGES` in `site/src/content/site.ts` |
| The sentence about analytics, on the privacy page and in the footer | `ANALYTICS_NOTE` in the same file. The privacy page has it where its text says `{{analytics}}` |

- **These pages speak for Andrew.** He reads a change to their text before it is merged. Write only what the code or he confirms: what the site stores, which services see a request, and where to send a report.
- **The privacy page follows the build.** A build without analytics, such as a fork's, says that it runs none.
- **No email address.** The contact page leads to GitHub issues and to the contact page of `www.andrewconnell.com`.
- **To add a page,** add it to `TEXT_PAGES` and write its file. The build fails when the file has no title, or has a `{{mark}}` that it does not know.

## Code blocks

Code has the colors and the buttons of `www.andrewconnell.com`. That site is built with Hugo, which colors code with [Chroma](https://github.com/alecthomas/chroma), so this site uses Chroma too (ADR [0022](adrs/0022-the-site-colors-code-with-chroma.md)).

- `site/tools/chroma.mts` downloads Chroma's release, checks it, and has its version and checksums. When the download fails three times, the build fails and the live site stays as it was
- `site/tools/highlight.mts` runs it on every snippet when the site builds. Code without a language, or with `text`, stays in one color
- The colors are in `site/src/index.css`. They come from `chroma-brand.css` in the repo of `www.andrewconnell.com`, and the shared variables such as `--accent` and `--faint` from its `semantic-tokens.css`. When one changes there, change it here

To raise the version, when `www.andrewconnell.com` moves to a Hugo with another Chroma:

1. Find the version in that Hugo: `go version -m "$(which hugo)" | grep chroma`
1. Change `CHROMA_VERSION` in `site/tools/chroma.mts`, and the checksums to those in the release's `chroma-<version>-checksums.txt`
1. Run `npm test`. It colors every snippet and checks that the text stays the same

## The contents list

`site/src/content/contents.ts` makes it from the page's sections and their `###` headings, and the runbook's `##` headings. On a wide screen it follows the reader and shows the reading progress. On a small one it is a card that opens. `site/src/browser/useContents.ts` and `tocRail.ts` are ports of `Toc.tsx` and `tocRail.ts` in the repo of `www.andrewconnell.com`.

## The social image

Link previews of every page show `site/public/social.png`. Its source is `site/social/card.html`, and the comment at the top of that file has the command that makes the PNG again. The tags come from `socialImage` in `site/src/content/site.ts`.

## Structured data

The home page has JSON-LD, from `site/src/generate/jsonld.ts`. It names the site as a `WebSite` and Andrew Connell as its publisher, and lists the plugins as the cards do: the plugins, then the presets and tools. The pages about the site have an `AboutPage`, a `ContactPage` or a `WebPage` in place of the list. The `@id` of the person is the one that `www.andrewconnell.com` uses, so the two sites name the same person. Add only values that the page shows.

A plugin's page has three more entities:

| Entity | What it says |
| --- | --- |
| `WebPage` | The page, as a part of the site |
| `BreadcrumbList` | The links above the page's title: all plugins, then the category, then the page |
| `SoftwareSourceCode` | The package: its name, description, version, source and npm address |

The package is a `SoftwareSourceCode` and not a `SoftwareApplication`. Google accepts a `SoftwareApplication` only with a rating or a review, and the plugins have none, so every page would be reported as an invalid item.

### Steps

A plugin's page also has a `HowTo`, from the "Steps" section of the package's `RUNBOOK.md`, which the page shows under "Agent runbook". Its name is the title of the runbook, without "Runbook:".

- **Each item of the numbered list is a step,** with its text, code and checks. A new package needs no change here.
- **The list ends at the next heading.** A part such as "Deploy, only with approval" is not a step of adding the package.
- **Google shows no result for it.** It stopped showing how-to results in 2023. The `HowTo` is for other search engines and for answer engines.

`site/src/content/howto.ts` reads the steps, and the build fails when a runbook has none.

### Questions and answers

A page with an "FAQ" section also has a `FAQPage`, with each question and the text of its answer.

- **On a plugin's page,** the section is `## FAQ` in the package's `README.md`, after "Troubleshooting". Each `### ` heading is a question, and the paragraphs under it are its answer. An answer has no list, code block or table, because the structured data has it as text.
- **On the home page,** the section is `site/content/home.md`, in the same form. The page shows it under the plugins, and `index.md` has it too. It speaks for Andrew, as the pages about the site do, so he reads a change to it before it is merged.
- **An answer says only what the page says elsewhere.** Structured data describes the page, and does not add to it.
- **The questions are not in the page's contents list.** They are sentences, and too long for it.
- **Google shows no FAQ result for this site.** Since 2023 it shows them only for well-known government and health sites. The `FAQPage` is for other search engines and for answer engines.

`site/src/content/faq.ts` reads the section for the structured data, and the build fails when the section has another form.

## Files for agents

The build writes these from the same data as the pages, so a new plugin needs no change here either.

| File | What it is |
| --- | --- |
| `/llms.txt` | Every plugin by category: what it does, its page and its runbook. Then the presets and tools, and the pages about the site |
| `/index.md` | The home page as Markdown: what each card says, by category, then the presets and tools under their own heading |
| `/catalog.json` | The same list as data, in `plugins`. A preset or tool has the `category` `presets-and-tools` |
| `/plugins/<name>/index.md` | The plugin's page as Markdown, with the runbook as its last section |
| `/plugins/<name>/llms.txt` | The runbook, with a link to the README at the end |
| `/about/index.md`, `/contact/index.md`, `/privacy/index.md` | The pages about the site as Markdown |
| `/robots.txt` | Allows every crawler. `Content-Signal` allows search and answers, and not training |

Every page points to its Markdown and its runbook, in the head and in links that only agents see. Relative links in a README or a runbook become links to GitHub.

A page and its `index.md` say the same. When a page gets a new part, write that part in its Markdown too, from the same data. `renderHomeMarkdown` and `renderPluginMarkdown` in `site/src/generate/agents.ts` write the two files, and a test fails when a heading of a plugin's page is not in its Markdown.

## When a plugin appears

This is the normal build. With `SITE_TEST=on`, the build does not ask npm and has a page for every plugin, so that the browser tests cover a new plugin before its release. Never deploy that build.

A plugin is on the site when people can install it. The build leaves it out when its version in `.release-please-manifest.json` is `0.0.0`, or when npm does not have it or has only a prerelease.

If npm does not answer, a released plugin stays on the site with the version from `package.json` and no downloads. Between the release and the first publish to npm, that can list a plugin that nobody can install yet.

## How the site is served

```text
browser or agent -> Cloudflare -> shared Worker -> GitHub Pages
```

GitHub Pages holds the files, but it sends fixed response headers and ignores `Accept`. One Cloudflare Worker in front of all the `andrewconnell.com` project sites adds what is missing ([ADR 0027](adrs/0027-response-headers-come-from-a-shared-worker.md)). It is not in this repo, and a deploy of the site needs no Cloudflare token.

| Header | On | Value |
| --- | --- | --- |
| `Strict-Transport-Security`, `X-Content-Type-Options` | everything | one year; `nosniff`. Cloudflare sends these two for the whole domain. |
| `Content-Security-Policy-Report-Only` | pages | one policy for all the project sites, with a new nonce for each response. It becomes `Content-Security-Policy` once its reports are clean. |
| `X-Frame-Options` | pages | `DENY` |
| `Referrer-Policy` | pages and their markdown | `strict-origin-when-cross-origin` |
| `Link` | pages | the page's `index.md` and `/llms.txt` |
| `Vary` | pages and their markdown | `Accept` |
| `Cache-Control` | everything | `private, no-cache` for HTML, `max-age=600` for other files |

A client that prefers `text/markdown` gets the page's `index.md` at the page's own address. A page without one gets HTML.

### What a change to the site must take into account

- **Response headers** belong in the shared Worker. Do not add a `_headers` file or a `<meta>` policy: GitHub Pages ignores the first, and the second adds a policy on top of the Worker's.
- **A new third-party host**, for a script, a style, an image, a font, a frame or a call, needs a change to the shared policy first. Once the policy is enforced, the browser blocks a host that it does not list.
- **An inline script** needs nothing. The Worker puts the nonce on every `<script>` in the page.
- **Each page needs an `index.md` beside it.** The build writes it.
- **The custom domain** stays set in this repository's Pages settings. The Worker reads the site from GitHub Pages under that name.
- **A local preview** sends none of these headers.

### When the site breaks

| Problem | What to do |
| --- | --- |
| A page has the wrong content | It is the site. Fix it here and deploy. |
| The console shows a blocked resource | It is the policy. Have the host added to it, or the policy set back to report-only. |
| A header or the markdown is wrong, or several project sites fail at once | It is the Worker. Have its last change reverted. |

To take the site off Cloudflare, the owner of the domain sets its DNS record back to DNS only. Visitors then reach GitHub Pages directly, without the headers.

> [!WARNING]
> Check GitHub's own certificate for the site first. Browsers that have visited refuse the site for a year without a valid one, and GitHub may not renew it while the record goes through Cloudflare. When it is no longer valid, leave the record as it is and have the Worker fixed or taken out of the path instead.

This shows the dates of GitHub's certificate. The name is the one that GitHub Pages answers for:

```bash
echo | openssl s_client -connect andrewconnell.github.io:443 \
  -servername heftplugins.andrewconnell.com 2>/dev/null |
  openssl x509 -noout -subject -enddate
```

## Deploy

`.github/workflows/site.yml` builds the site from `main` and publishes it to GitHub Pages:

- when a push to `main` changes the site or a file that it shows
- after a release, when every package is published and npm shows the new versions
- every day, for npm's versions and downloads
- by hand, from the Actions tab

npm can take some minutes to show a new version. After a release, `scripts/wait-for-npm.mts` waits for it, for up to 15 minutes. If npm takes longer, the site shows the new version after the next deployment. A build that finds no plugin on npm fails, so the site stays as it was.

The domain is a setting of the repository, under **Pages**, and a DNS record: a `CNAME` from `heftplugins.andrewconnell.com` to `andrewconnell.github.io`, which goes through Cloudflare ([How the site is served](#how-the-site-is-served)). To set up a new domain, leave the record DNS only until GitHub has issued its certificate and **Enforce HTTPS** is on.

## Scans of the live site

[Agentic Rollcall](https://github.com/andrewconnell/agentic-rollcall) reports how well AI agents can read the site. Two workflows run it, and each writes a scorecard to the job summary. Both run on the 1st of each month, from `site-scan-monthly.yml`, and by hand. Rollcall's own scanner also runs after a push to `main` deploys the site, but not after the daily build:

| Workflow | Scanners | Sends the URL to | Artifacts |
| --- | --- | --- | --- |
| `site-scan-scanners.yml` | [isitagentready.com](https://isitagentready.com/), [isagentready.com](https://isagentready.com/) and [afdocs](https://afdocs.dev/) | the two hosted scanners | `agentic-rollcall-three-scanners`, `report-three-scanners.html` |
| `site-scan-rollcall.yml` | Rollcall's own scanner, with the `content` profile unless `profile` names others | no scanning service | `agentic-rollcall-own-scanner`, `report-own-scanner.html` |

- **Findings never fail a run or a deploy.** To leave out a rule that cannot apply to this site, add an [accept file](https://github.com/andrewconnell/agentic-rollcall#accept-a-failure-you-chose) and give it to both workflows as `accept-file`.
- **afdocs reads every page in the sitemap.** The workflow lists the pages just before the scan, and the job fails when it cannot. Otherwise afdocs would pick a random sample, which could pass for a full audit. A run by hand for another URL uses the sample.
- **A site that does not answer is not scanned.** The run shows a warning instead.
- **The action is pinned** to a commit of a release. Update the commit and the version comment by hand, in both workflows.

`scripts/site-scans.test.mts` checks these workflows.

GitHub turns off scheduled workflows in a public repository after 60 days without activity in it. Turn `site-scan-monthly.yml` on again from the Actions tab.

GitHub Pages cannot send its own headers, or answer with Markdown when a client asks for it with an `Accept` header. The shared Worker does both, so a finding about either one is for the Worker, not for this repo.

## Analytics

The deployed site has the same analytics as `www.andrewconnell.com`, under the same rules. Each system has its own repository variable. A variable that is not set, or is `REPLACE_THIS`, leaves its system off.

| System | Follows the visitor's choice | Loaded by | Variable |
| --- | --- | --- | --- |
| Ahrefs Web Analytics | no, it stores nothing on the device | its tag in the page | `AHREFS_ANALYTICS_ID` |
| Cloudflare Web Analytics | no, it stores nothing on the device | its tag in the page | `CLOUDFLARE_WEB_ANALYTICS_TOKEN` |
| Google Analytics 4 | yes | the shared consent script | `GOOGLE_ANALYTICS_ID` |
| Microsoft Clarity | yes | the shared consent script | `MICROSOFT_CLARITY_ID` |
| Application Insights | only its cookies | the shared consent script | `AZURE_APPINSIGHTS_CONNECTION_STRING` |

The shared consent script is `https://www.andrewconnell.com/shared/v1/consent.js` (ADR [0009](adrs/0009-the-site-uses-the-shared-consent-script.md)). It shows the cookie banner and the preferences, and one choice counts on every `andrewconnell.com` site that has it.

- Analytics are on until the visitor says no, in every region. Visitors in the EU, the EEA and the UK, and visitors whose region is not known, see the banner
- After a no, Google Analytics 4 and Clarity do not load, and Application Insights sets no cookies
- The script does nothing on a host that it does not list, such as `localhost`
- The **Cookie Preferences** link in the footer opens the preferences in place. That works only for exactly `https://www.andrewconnell.com/#cookie-preferences`

The site sends these events, to Ahrefs and to the consent script. Google Analytics 4 shows the names with `_` in place of `/`.

| Event | When |
| --- | --- |
| `site/copy_install_command` | Someone copies an install command. `plugin` says which one |
| `site/copy_agent_prompt` | Someone copies an agent prompt. `plugin` says which one |
| `code_block/copy` | Someone copies a snippet with its button. `plugin`, `language` |
| `code_block/toggle_linenos` | Someone turns a snippet's line numbers on or off. `plugin`, `on` |
| `code_block/toggle_wrap` | Someone turns a snippet's line wrap on or off. `plugin`, `on` |
| `toc/nav_click` | Someone clicks a link in the contents list. `plugin`, `headingId` |

The last four have the names that `www.andrewconnell.com` uses for the same controls. Every value is a string, because Ahrefs takes only strings.

Ahrefs would also report every click on a link and every form. The script tag turns both off.

Only a build with `SITE_ANALYTICS=on` has analytics, and only `site.yml` sets that, only in `andrewconnell/heft-plugins`. A fork's site has none. The ids are public, because they ship in the page, but they stay out of the repo. The build fails when one is malformed, and prints the systems that are on. The footer note appears only when something runs.

A build with `SITE_TEST=on` also writes a copy of the site with placeholder ids to `site/.build/analytics-dist`. `e2e/analytics.spec.ts` tests the banner, the choice and the events on it. It loads the live consent script, so it needs a network, and it fails while that script does not list this site.

This is about the site only. The plugins collect nothing: ADR [0002](adrs/0002-no-telemetry-or-install-scripts.md).

## How it works

1. `src/content/` turns the package files into typed data. `marked` parses the README at build time, so the browser gets no parser and no HTML from a README
1. `vite build` builds the client, and `vite build --ssr` the renderer
1. `tools/prerender.mts` writes each page as static HTML with its data beside it. React then takes over in the browser. Without JavaScript the pages read fully, with colored code and every link of the contents list. The search, the theme button, the tabs, the buttons of the code blocks, the copy buttons and the reading progress need it

The look and several components come from Zonekeeper's site. There are no screenshot tests, because each new plugin would change them.
