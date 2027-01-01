# Code Blocks and Contents List Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give plugin pages the code blocks and the contents list of `andrewconnell.com`.

**Architecture:** `tools/prerender.mts` runs Chroma's command-line release on every code block and stores the result as `[class, length]` pairs beside the snippet, so the text is never stored twice and cannot change. React renders the pairs as spans. The contents list is a React component that renders static links, plus one effect, ported from the blog, that moves the marker, folds groups and fills the progress bar.

**Tech Stack:** React 19, Tailwind 4, Vite 8, Vitest 5, Playwright, Chroma 3.1.1.

**Spec:** `docs/superpowers/specs/issue-130-20270101-code-blocks-and-contents-design.md`

## Global Constraints

- "The blog" is the repo of `www.andrewconnell.com`, at `origin/main`. Read its files with `git show origin/main:<path>`. Never change that repo. The spec's table lists the files
- Work in `.claude/worktrees/issue-130-code-blocks-and-contents`. Commands below run in its `site/` folder, on Node.js 24 (`fnm exec --using=v24 <command>`)
- TypeScript only. `tools/*.mts` use only syntax that Node.js can strip, and Node.js built-ins. No new npm package
- Nothing from a README or from Chroma is rendered as HTML
- `index.md`, `llms.txt` and `catalog.json` stay byte for byte the same
- Every existing test keeps passing. Change one only where this plan names it
- Code comments wrap at about 72 columns, prose in Markdown does not wrap
- Commits: Conventional Commits, title of 50 characters or fewer, lowercase bullets, then `related #130`, then `Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>`

## Checked before this plan

- The Chroma 3.1.1 release and Hugo 0.173.1 gave the same HTML for all 157 snippets in the repo, and the text of each was exactly the snippet. The spec's "first task" is done
- One run per snippet takes 1.3 seconds for all of them. `chroma` reads a snippet from standard input
- `--fail` with an unknown language exits with 1 and prints nothing

## Review Focus

- A link in the phone's contents card: closing the card moves the text up, and the heading must still be in view afterwards (Task 5)
- A Ctrl, Cmd or middle click in the contents list opens a new tab as usual, and does not move the marker (Task 4)
- Opening a page at `#page:runbook`, or going back to it: the right entry is marked and its group is open at first paint of the script (Task 4)
- Someone selects code by hand and copies it: no line numbers in the clipboard (Task 3)
- No network on a later build: the cached Chroma is used and nothing is downloaded. A half-finished download is never used (Task 1)

---

### Task 1: Color the code when the site builds

**Files:**
- Create: `site/tools/chroma.mts`, `site/tools/highlight.mts`, `site/test/chroma.test.ts`, `site/test/highlight.test.ts`
- Modify: `site/src/content/types.ts` (the `code` block), `site/tools/prerender.mts` (after `loadCatalog`)

**Interfaces:**
- Produces, in `types.ts`: `export type CodeToken = [className: string, length: number];` and the block `{ type: "code"; language: string; value: string; tokens?: CodeToken[] }`. An uncolored piece has the class `""`. The lengths add up to `value.length`
- Produces, in `chroma.mts`: `export const CHROMA_VERSION = "3.1.1"`, `export function ensureChroma(options?: { cache?: string; download?: (url: string) => Promise<Uint8Array>; platform?: string; arch?: string }): Promise<string>`, the path of the program
- Produces, in `highlight.mts`: `export function readTokens(html: string): { text: string; tokens: CodeToken[] }` and `export function colorPlugin(plugin: CatalogPlugin, chroma: string): CatalogPlugin`

- [ ] **Step 1: Write the failing tests for `ensureChroma`** in `test/chroma.test.ts`, each with its own temporary `cache` and a fake `download`:
  - `"rejects a download with another checksum"`: `download` gives `new Uint8Array([1])`. Rejects with `/checksum/` and names the archive. The cache has no program afterwards
  - `"uses the cached program without a download"`: a file is already at `<cache>/3.1.1/chroma`. Resolves to it, and `download` has 0 calls
  - `"tries a failed download three times"`: `download` always rejects. Rejects with `/chroma-3.1.1-linux-amd64\.tar\.gz/` after 3 calls, for `platform: "linux", arch: "x64"`
  - `"names a system that has no release"`: `platform: "aix"` rejects with `/aix/`
- [ ] **Step 2: Run** `npx vitest run test/chroma.test.ts`. Expected: FAIL, the module does not exist
- [ ] **Step 3: Implement `tools/chroma.mts`.** The address is `https://github.com/alecthomas/chroma/releases/download/v3.1.1/chroma-3.1.1-<os>-<cpu>.tar.gz`, with `x64` as `amd64`, `win32` as `windows`, and `chroma.exe` as the program on Windows. The default cache is `site/.build/chroma`, which git ignores. Check the SHA-256 before unpacking with the system's `tar`. Unpack into a temporary folder inside the cache and rename it to `3.1.1`, so a stopped run leaves nothing that looks complete. If another run got there first, use its folder. Wait 1 and then 3 seconds between tries, and take the wait as a parameter with a default so the test does not wait. The checksums:

| Archive | SHA-256 |
| --- | --- |
| `darwin-amd64` | `4b9b17529f0feece9e1f4ac4a5eec0cb96b5ee19a15854ef8692bb368f7f89a2` |
| `darwin-arm64` | `eb41e9bd0b706b822b541796e533f17fccdfdcebe353792f653e463649b0540a` |
| `linux-amd64` | `6d29fa9052f6a3c3bbcfea6dc7d4a0e23f29bce07281396176c7aeda6c072898` |
| `linux-arm64` | `4a1ca059ba9ebeb7e7dd938571163ce98d63e127eb515e1e1c317fd613544a66` |
| `windows-amd64` | `3bd0c21b09a769adc21e8b5bf553b46a2b93b08314b81ef1386849eaa3dcbd75` |
| `windows-arm64` | `44f56b242c5cc7c8ee9d6c38b3b8136de3d982097bc451b134615971b4d57395` |

- [ ] **Step 4: Run the test again.** Expected: PASS
- [ ] **Step 5: Write the failing tests for coloring** in `test/highlight.test.ts`. `beforeAll` calls `ensureChroma()` with a timeout of 120 seconds:

```ts
it("reads Chroma's HTML as pieces", () => {
  const html = '<pre class="chroma"><code><span class="line"><span class="cl"><span class="nt">&#34;a&#34;</span><span class="p">:</span> <span class="mi">1</span>\n</span></span></code></pre>';
  expect(readTokens(html)).toEqual({ text: '"a": 1\n', tokens: [["nt", 3], ["p", 1], ["", 1], ["mi", 1], ["", 1]] });
});
```

  - `"throws on markup that it does not know"`: `readTokens('<pre class="chroma"><code><b>x</b></code></pre>')` throws `/<b>/`
  - `"colors every snippet, and keeps its text"`: `loadCatalog` on the repo with `unreleased: true` and an `npm` that gives `{ state: "unknown" }`, then `colorPlugin`. Every `code` block in `intro`, `sections` and `runbook.blocks`, also in lists and quotes, has lengths that add up to `value.length`, and `tokens` is set unless the language is `""` or `"text"`. More than 100 blocks were seen
  - `"leaves plain text alone"`: a fence without a language, and `text`, get no `tokens`
  - `"names the file and the language that Chroma does not know"`: a runbook block with the language `nosuch` throws an error that matches `/RUNBOOK\.md.*nosuch/`
  - `"changes nothing else"`: `readme` and `runbook.markdown` are the same as before
- [ ] **Step 6: Run** `npx vitest run test/highlight.test.ts`. Expected: FAIL, the module does not exist
- [ ] **Step 7: Implement `tools/highlight.mts`.** Run `chroma --fail --lexer=<language> --html --html-only` with `execFileSync` and the snippet as `input`. The language is an argument of its own, never part of a shell command. Accept only `pre`, `code` and `span class="…"` tags and the entities `&#34; &#39; &lt; &gt; &amp;`. Ignore the classes `line` and `cl`. Join neighbors with the same class. Throw when the text is not exactly `value`
- [ ] **Step 8: Use it in `prerender.mts`:** `colorPlugin` on every plugin that `loadCatalog` returns, before `writePage`
- [ ] **Step 9: Run** `npm run typecheck && npm test`. Expected: PASS
- [ ] **Step 10: Commit** `feat(site): color code with Chroma`

### Task 2: Shared colors, code colors and scrollbars

**Files:**
- Modify: `site/src/index.css`

**Interfaces:**
- Produces: the class `code-block` on a block's frame, with `data-linenos` and `data-wrap` (`"true"` or `"false"`), and `line` on each line. Chroma's short classes get colors inside `.code-block`. The class `themed-scrollbar` for anything that scrolls by itself

- [ ] **Step 1: Set the shared values.** Light: `--faint: #6C695B`, `--accent: #AE4E00`, `--accent-hover: #8F4000`, `--status-green: #176B45`. Dark: `--faint: #7C89A5`, `--status-green: #6FCF97`. Leave `--button` and `--button-hover`
- [ ] **Step 2: Port the code colors** from `chroma-brand.css`, light and dark, with `.code-block` in place of `.chroma`. Leave out the collapse rules, the `.hl` rule and the `.lntable` and `.lntd` rules
- [ ] **Step 3: Add line numbers as a CSS counter.** `.code-block[data-linenos="true"] .line::before` shows the number in `--faint`, right aligned, with `1rem` after it, and as wide as the block's last number. Write `content: counter(line) / ""`, so that screen readers skip it. Wrapping is `white-space: pre-wrap; word-break: break-word`
- [ ] **Step 4: Port the scrollbar rules** from the blog's `styles.css`, with the older Safari fallback, onto `.themed-scrollbar`. Add the class to the table frame in `Markdown.tsx`
- [ ] **Step 5: Run** `SITE_TEST=on npm run build && npm run test:browser`. Expected: PASS, contrast in both themes included
- [ ] **Step 6: Commit** `feat(site): use the blog's colors`

### Task 3: The code block and its buttons

**Files:**
- Modify: `site/src/components/CodeBlock.tsx`, `site/src/components/Markdown.tsx`, `site/src/components/PluginPage.tsx`, `site/src/components/Icon.tsx`, `site/src/browser/analytics.ts`
- Create: `site/src/components/PluginSlug.ts`, `site/test/code-block.test.tsx`
- Test: `site/e2e/site.spec.ts`, `site/e2e/analytics.spec.ts`

**Interfaces:**
- Consumes: `CodeToken` (Task 1), `.code-block` and `themed-scrollbar` (Task 2), `useCopy`
- Produces: `CodeBlock({ language, value, tokens }: { language: string; value: string; tokens?: CodeToken[] })`. `PluginSlug`, a React context with the page's slug and the default `""`, which `PluginPage` provides
- Produces, in `analytics.ts`: `trackEvent<N extends EventName>(name: N, props: SiteEvents[N]): void`, where `SiteEvents` maps each name to its properties, all strings:

```ts
export interface SiteEvents {
  "site/copy_install_command": { plugin: string };
  "site/copy_agent_prompt": { plugin: string };
  "code_block/copy": { plugin: string; language: string };
  "code_block/toggle_linenos": { plugin: string; on: "true" | "false" };
  "code_block/toggle_wrap": { plugin: string; on: "true" | "false" };
  "toc/nav_click": { plugin: string; headingId: string };
}
```

- [ ] **Step 1: Write the failing unit tests** in `test/code-block.test.tsx`:
  - `"renders each line, and exactly the snippet"`: for `value` `'{\n  "a": 1\n}'` with tokens, `pre.textContent` is `value`, there are 3 `.line` elements, and `.nt` holds `"a"`. Also for a token that spans two lines, and for a block without `tokens`
  - `"starts with line numbers on and wrapping off"`: `data-linenos="true"`, `data-wrap="false"`, and `aria-pressed` `true` and `false`
  - `"copies the snippet and says so"`: the clipboard gets exactly `value`, the live region says `Copied`, and `trackEvent` sent `code_block/copy` with `{ plugin: "stylelint", language: "json" }`. No event when the copy fails, and the live region says `Copy failed`
  - `"reports each toggle with its new state"`: the first click on line numbers sends `{ plugin: "stylelint", on: "false" }`, the first on wrap `{ plugin: "stylelint", on: "true" }`
  - `"keeps each block's state apart"`: two blocks, one toggled
  - `"calls a fence without a language text"`: the event and the accessible name say `text`
- [ ] **Step 2: Run** `npx vitest run test/code-block.test.tsx`. Expected: FAIL
- [ ] **Step 3: Implement.** The frame, the button sizes, the icons and the places are in the blog's `render-codeblock.html` and `CodeToolbar.tsx`. The labels are `Copy code`, `Toggle line numbers` and `Toggle line wrap`, and the hints go in `title`. The scrolling `pre` keeps `tabIndex={0}` and gets `role="group"` and the name `<language> code`. The buttons have `needs-js`. They show on hover of the frame and on focus inside it. Under `@media (hover: none)` they always show, and the `pre` has room for them above the first line
- [ ] **Step 4: Run** `npm run typecheck && npm test`. Expected: PASS
- [ ] **Step 5: Write the browser tests.** In `site.spec.ts`, for `/plugins/stylelint/`:
  - `"copies a snippet exactly, with numbers and wrapping on"`: the clipboard equals the block's text in the page's data
  - `"selecting code leaves the line numbers out"`: select the `pre` and press the copy keys. The clipboard has no line that starts with its number
  - `"shows the code buttons"`: on `desktop`, opacity 0, then 1 on hover, and 1 when Tab reaches a button. On `phone`, 1 from the start, and the buttons' box does not overlap the first `.line`'s box
  - `"wraps and unwraps"`: a block that scrolls sideways does not after the click
  - In `"reads fully without JavaScript"`: a `.nt` element is visible, and there are still no buttons
  - In `analytics.spec.ts`: a copy and both toggles reach Ahrefs and Google Analytics 4 with the names and properties above
- [ ] **Step 6: Run** `SITE_TEST=on npm run build && npm run test:browser`. Expected: PASS
- [ ] **Step 7: Commit** `feat(site): add the blog's code buttons`

### Task 4: The contents list on a wide screen

**Files:**
- Create: `site/src/browser/tocRail.ts`, `site/src/browser/useContents.ts`, `site/src/content/contents.ts`, `site/src/components/Contents.tsx`, `site/test/toc-rail.test.ts`, `site/test/contents.test.tsx`
- Modify: `site/src/components/PluginPage.tsx`, `site/src/index.css`, `site/test/plugin-page.test.tsx`
- Test: `site/e2e/site.spec.ts`

**Interfaces:**
- Consumes: `trackEvent`, `PluginSlug` (Task 3), `plainText` from `content/markdown.ts` moved to `content/contents.ts`, because the browser must not load `marked`. `markdown.ts` exports it again
- Produces: `interface ContentsEntry { id: string; title: string; children: { id: string; title: string }[] }`, `contentsOf(plugin: PluginPage, runbook: { id: string; title: string }): ContentsEntry[]`, `Contents({ entries }: { entries: ContentsEntry[] })`, and `useContents(ref: RefObject<HTMLElement | null>, onNavigate: (id: string) => void): void`

- [ ] **Step 1: Port `tocRail.ts` and its tests** to this repo's style, every test included. Run `npx vitest run test/toc-rail.test.ts`. Expected: PASS
- [ ] **Step 2: Write the failing tests** in `test/contents.test.tsx`:
  - `"lists sections, their subheadings and the runbook"`: `contentsOf` takes only headings of depth 3 or less as children, in order, with `runbook:` ids under `page:runbook`
  - `"marks the first entry and opens its group"`: on mount at the top, one link has `aria-current="true"`, and only its group has `data-open`
  - `"opens the group of the current heading"`: with stubbed heading positions and a scroll event, the third section is current and only its group is open
  - `"fills the progress bar"`: `aria-valuenow` and the text are `0` and `0%` at the top, `100` and `100%` at the end
  - `"counts a click"`: `toc/nav_click` with `{ plugin: "stylelint", headingId: "options" }`. A click with Ctrl or Cmd sends nothing and does not move the marker
  - `"stops listening when it goes away"`: no scroll listener is left after unmount, under `StrictMode`
- [ ] **Step 3: Run them.** Expected: FAIL
- [ ] **Step 4: Implement.** `Contents` renders the markup of the "desktop" and "progress" variants of `blog-toc.html`, with the first group open. `useContents` is the first effect of the blog's `Toc.tsx` without `watchTitle`. It changes attributes and styles on elements that React does not render again, so `Contents` must have no state. Two differences:
  - A plain click is not prevented. The browser then moves the keyboard position, sets the address and scrolls, smoothly because of the page's `scroll-behavior`. The effect still pauses the scroll tracking until the scroll ends
  - The prerendered HTML has no `style` attribute. Only the effect sets styles
- [ ] **Step 5: Place it in `PluginPage`**, in place of the "On this page" list: sticky at `top-24`, `max-h-[calc(100dvh-7rem)]`, with the list scrolling in `themed-scrollbar` and the progress bar outside it. The navigation's name is `Table of contents`. The progress is measured on the `article`. Add the folding rules from the blog's `styles.css`, with everything open without JavaScript. Update the two tests that use the name `On this page` or the first `nav a`
- [ ] **Step 6: Run** `npm run typecheck && npm test`. Expected: PASS
- [ ] **Step 7: Write the browser tests**, on `desktop`:
  - `"follows the reader"`: after scrolling to `#options`, its link is current, its group is open, the others are closed, the progress is between 1 and 99, and at the end of the page it is 100%
  - `"starts at the heading in the address"`: open `/plugins/stylelint/#page:runbook`. Agent runbook is current and its group is open
  - `"keeps the keyboard position after a click"`: click `Options`, press Tab. The focus is inside or after the Options section
  - In the no-JavaScript test: every link of the list is visible
- [ ] **Step 8: Run** `SITE_TEST=on npm run build && npm run test:browser`. Expected: PASS
- [ ] **Step 9: Commit** `feat(site): add the blog's contents list`

### Task 5: The contents card on a phone

**Files:**
- Create: `site/src/components/ContentsCard.tsx`
- Modify: `site/src/components/PluginPage.tsx`, `site/src/components/Icon.tsx`, `site/src/index.css`, `site/test/contents.test.tsx`
- Test: `site/e2e/site.spec.ts`, `site/e2e/analytics.spec.ts`

**Interfaces:**
- Consumes: `ContentsEntry`, `trackEvent`, `PluginSlug`
- Produces: `ContentsCard({ entries }: { entries: ContentsEntry[] })`, hidden from `lg` up. `Contents` is hidden below `lg`

- [ ] **Step 1: Write the failing unit tests:** `"opens and closes"` (`aria-expanded` goes `false`, `true`, `false`), and `"closes after a link, and counts it"` (`toc/nav_click`)
- [ ] **Step 2: Run** `npx vitest run test/contents.test.tsx`. Expected: FAIL
- [ ] **Step 3: Implement** the "mobile" variant of `blog-toc.html`, without its page controls. Closed links are not in the tab order. A link closes the card at once, without the transition, so the scroll target does not move. Without JavaScript the card is open and its button is a plain heading
- [ ] **Step 4: Write the browser tests**, on `phone`: `"the contents card leads to a section"` opens the card, taps `Agent runbook`, and the heading is in the viewport, also 500 ms later. In the no-JavaScript test its links are visible. In `analytics.spec.ts`, one `toc/nav_click` reaches Ahrefs and Google Analytics 4. Change `"shows the runbook, and copies it and the agent prompt"`, which clicks a link in the list, to open the card first on `phone`
- [ ] **Step 5: Run** `npm run typecheck && npm test && SITE_TEST=on npm run build && npm run test:browser`. Expected: PASS
- [ ] **Step 6: Commit** `feat(site): add the contents card for phones`

### Task 6: Docs, and a look at the result

**Files:**
- Modify: `docs/site.md`, `docs/adrs/README.md`
- Create: `docs/adrs/####-the-site-colors-code-with-chroma.md`, with the next free number when it is written

- [ ] **Step 1: Update `docs/site.md`:** how code is colored, where the version and checksums are, that the first test or build downloads the program, how to raise the version (`go version -m "$(which hugo)" | grep chroma` gives the one in the installed Hugo), the four events in the table, the failures for an unknown language and a failed download in "The build fails", and the new needs-JavaScript parts. Name the shared color values and where they come from
- [ ] **Step 2: Write the ADR**, `Proposed`: Chroma's own release, with the alternatives from the spec. Add it to the index
- [ ] **Step 3: Check that the files for agents did not change.** Build `origin/main` in a temporary worktree and this branch, both with `SITE_TEST=on`, and compare every `index.md`, `llms.txt` and `catalog.json` with `diff -r`. Expected: no difference, unless a README changed on `main`
- [ ] **Step 4: Look at it.** Take screenshots of `/plugins/stylelint/` and of the same parts of an article on `www.andrewconnell.com`, in light and dark, at 1280 and 360 pixels wide. List and fix what differs from the spec
- [ ] **Step 5: Run everything once more** from the root: `node scripts/plugin-rules.mts`, `node --test scripts/*.test.mts`, and the full run of Task 5, Step 5. Expected: PASS
- [ ] **Step 6: Commit** `docs(site): describe code blocks and contents`

## Delivery

Delete this plan from the branch as its last commit. Open one pull request titled `feat(site): match the blog's code and contents`, with `closes #130`. A second agent reviews it, and its findings are fixed before the merge.
