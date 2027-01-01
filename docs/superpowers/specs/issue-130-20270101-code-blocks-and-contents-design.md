# Code blocks and contents list: design

Every fenced code block on `heftplugins.andrewconnell.com` gets the look and controls of the ones on `andrewconnell.com`, and plugin pages get the same contents list. Andrew wants the two sites to be consistent.

The reference is the `andrewconnell/andrewconnell.com` repo. Called "the blog" below:

| Part | File in the blog's repo |
| --- | --- |
| Code block markup and defaults | `themes/andrewconnell-v7-spotlight/layouts/_default/_markup/render-codeblock.html` |
| Code colors | `themes/andrewconnell-v7-spotlight/assets/css/chroma-brand.css` |
| Shared color values | `themes/andrewconnell-v7-spotlight/assets/css/semantic-tokens.css` |
| Code buttons | `src/react-components/components/CodeToolbar.tsx` |
| Scrollbars, contents folding | `themes/andrewconnell-v7-spotlight/assets/css/styles.css` |
| Contents markup | `themes/andrewconnell-v7-spotlight/layouts/partials/blog-toc.html` |
| Contents behavior | `src/react-components/components/Toc.tsx` and `tocRail.ts` |
| Event names | `src/telemetry-service/AnalyticsEvents.ts` |

Where this document does not say otherwise, match the reference.

## Goals

- Code is colored by Chroma, the highlighter in the blog's Hugo, with the blog's palette in light and dark
- Every fenced block in a README or a runbook has copy, line number and wrap buttons
- Plugin pages have the "Contents" heading, the vertical bar that follows the scrolling, and the progress bar with its percentage
- The colors that both sites name have the same values again
- Clicks are counted under the blog's event names

## Not goals

- "Show more" for long blocks. The blog collapses blocks over 30 lines, and the longest here has 26
- Per-block settings in the Markdown fence, the title and page controls above the blog's contents list, and remembering a visitor's line number or wrap choice
- The install command and agent prompt box at the top of a page. It is a tab control and not a fenced block. It keeps its always visible copy button
- Changes to `andrewconnell.com`, to any README or runbook, or to the files for agents. `index.md`, `llms.txt` and `catalog.json` stay byte for byte the same

## What would make this a failure

- A snippet that is harder to copy than today, or a copy that contains line numbers or misses characters
- A page that needs JavaScript to read or color its code, or a highlighter in the browser's download
- A build or deployment that quietly publishes uncolored code

## Approaches

| Approach | Trade-off |
| --- | --- |
| **Chroma (Andrew's choice)** | The same highlighter and the same colors as the blog's Hugo builds. It is a Go program, so the build needs a tool from outside npm |
| Shiki | One npm package. Some words get a different color than on the blog |
| highlight.js | Smaller. Recognizes less, above all in bash, which is about half of the snippets |

Ways to run Chroma:

| Way | Trade-off |
| --- | --- |
| **Chroma's own command-line release (proposed)** | About 3 MB, with published checksums. Version 3.1.1 is the one in Hugo 0.173.1, which the blog pins in `hugoVersion` in its `package.json` |
| Hugo itself | The same result from about 22 MB, and a Hugo project only to color snippets |
| Commit the colored result | No tool in the build. Every README change then needs a generated file, and the two can differ |

The blog's controls cannot be copied as they are: they attach to HTML that Hugo writes. Here React renders the whole page, so they are normal components with the same look and behavior.

## Code blocks

### Coloring

- It happens in the build, in `tools/prerender.mts`, after the Markdown is parsed. The parser and its unit tests do not need Chroma
- Each code block in the page's data becomes lines of pieces, each with Chroma's short class (`nt`, `s2`) and its text. React renders them as text, so no HTML from a README or from Chroma reaches the page, as today
- The pieces joined together must equal the snippet exactly. The build fails and names the page when they do not. The copy button copies that same text
- A fence without a language, or with `text`, is not colored. A language that Chroma does not know fails the build, and the message names the file and the language
- Blocks inside lists and quotes are colored too, and so are the runbook's

### Getting Chroma

- A script in `site/tools/` downloads the release for the current system from `github.com/alecthomas/chroma`, checks it against a SHA-256 in the repo, and keeps it in a folder that git ignores. Later builds reuse it
- The version and the checksums are in one file. macOS, Linux and Windows, on x64 and arm64, are covered
- `npm test` and `npm run build` both do this by themselves, because the workflows test before they build. Neither workflow needs a new step. A failed download is tried again a few times, and then fails the build. The live site then stays as it was
- `docs/site.md` says to raise the version when the blog moves to a Hugo with another Chroma, and how to find which one it has
- The release and Hugo 0.173.1 gave the same result for all 157 snippets in the repo on 2027-01-01

### Look

- The blog's frame: rounded corners, thin border, card background, no title bar. The language label of today's title bar goes away for the eye, and stays in the accessible name of the code area
- Line numbers on, wrapping off at first, as on the blog. A one-line command gets a number too
- Line numbers are not part of the text, so selecting and copying by hand leaves them out as well
- Colors as in `chroma-brand.css`, in `src/index.css`

### Shared colors

Both sites use the same variable names, but the blog has since changed four values for better contrast. This site takes the blog's values, everywhere it uses these variables and not only in code blocks:

| Variable | Theme | From | To |
| --- | --- | --- | --- |
| `--faint` | light | `#8A8675` | `#6C695B` |
| `--faint` | dark | `#69768F` | `#7C89A5` |
| `--accent` | light | `#D96200` | `#AE4E00` |
| `--accent-hover` | light | `#B85200` | `#8F4000` |
| `--status-green` | light | `#1F8A5B` | `#176B45` |
| `--status-green` | dark | `#1F8A5B` | `#6FCF97` |

On the pages, link underlines, focus rings and the copy check mark get slightly darker in light mode, and the check mark gets lighter in dark mode. The `--button` variables exist only here and stay. With the new `--faint`, comments, line numbers and the progress percentage pass this site's 4.5:1 contrast check.

### Buttons

- Copy, line numbers, wrap, in this order, at the top right over the code. On a device that hovers, they appear when the pointer is over the block or the keyboard focus is in it. Where there is no hover (`@media (hover: none)`), they are always visible
- When they are always visible they must not cover code: the block leaves room for them
- The blog's icons, sizes, labels and hint texts. A hint is the browser's own (`title`), as on this site's other buttons, and not the blog's tooltip component. The line number and wrap buttons report their state with `aria-pressed`. Copy shows the check mark and says "Copied", as this site's copy buttons do today, and says when it failed
- Each block has its own state, and a reload starts again from the defaults
- Without JavaScript there are no buttons, and the code is colored and numbered

### Scrollbars

The blog's thin scrollbar, with `--faint` on no track and the accent color on hover, and its fallback for older Safari. It applies to code blocks, tables and the contents list.

## Contents list

- Replaces the "On this page" list on plugin pages, in the same place: a column on the left that stays in view, from the `lg` width up
- The heading is the blog's: its icon and "CONTENTS" in small capitals
- Lists the page's sections and "Agent runbook", with their `###` headings one level in. The runbook's own sections are that second level under "Agent runbook"
- A thin vertical line runs along the list and bends where the level changes. The part beside the current heading is in the accent color and glides to the next one
- Only the current section's second level is open. Without JavaScript everything is open
- An entry near the end of the page that the address names keeps its mark while the page is at its end, although its heading cannot reach the top. On the blog the mark goes to an earlier entry
- A click scrolls to the heading, smoothly unless the visitor prefers less motion, updates the address and marks the entry
- The progress bar is under the list, with its percentage always shown. The blog shows the number only on long articles, and Andrew asked for it. It runs from the top of the article to the end of the runbook
- The list scrolls by itself when it is taller than the window, and the progress bar stays visible
- Below `lg`, the blog's closed "Table of Contents" card is above the text, with the same links and no progress bar. Without JavaScript the card is open
- The geometry and progress functions of `tocRail.ts` are ported with their tests

## Events

Sent through this site's `trackEvent`, so they reach the same systems under the same consent as the two events of today.

| Event | When | Properties |
| --- | --- | --- |
| `code_block/copy` | A snippet was copied | `plugin`, `language` |
| `code_block/toggle_linenos` | Line numbers turned on or off | `plugin`, `on` |
| `code_block/toggle_wrap` | Wrapping turned on or off | `plugin`, `on` |
| `toc/nav_click` | A click in the contents list | `plugin`, `headingId` |

`plugin` is added to the blog's properties, as on this site's other events. Values are strings, because Ahrefs takes only strings. `language` is `text` when the fence has none. Heading ids come from the README, so nothing a visitor typed is sent.

## Tests

- Unit: joined pieces equal the snippet, for every README and runbook; an unknown language and a bad checksum fail with a clear message; the components' states, labels and events; the ported geometry
- Browser, in `e2e/`: copy gives the exact snippet with numbers on and wrapping on; both toggles; buttons on hover, on keyboard focus and on a touch device; the current entry, folding and progress while scrolling; the card on a phone; colored code and the full list without JavaScript; the new events in the analytics copy
- The checks that exist run on every page in both themes: contrast and other accessibility rules, unique ids, no dead links, nothing wider than the screen

## Docs

`docs/site.md` covers Chroma, its version, and the four events. An ADR, `Proposed`, records Chroma's command-line release in the build.

## Delivery

One pull request titled `feat(site): match the blog's code and contents`. It changes only the site, so no package gets a new version.

## Left to the builder

- How pieces are read from Chroma (its output format), and how they are stored in the page's data, as long as pages do not grow more than needed
- File and component names, and how the contents list is split into components
- The exact spacing that keeps the touch buttons clear of the code
