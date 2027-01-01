---
number: "0022"
title: The site colors code with Chroma's own release
status: Accepted
approval_date: 2027-01-01
---

# The Site Colors Code with Chroma's Own Release

## Context

### Problem

Code on the plugin pages had one color. Andrew wants it to look as it does on `www.andrewconnell.com`.

### Current State

- `www.andrewconnell.com` is a Hugo site. Hugo colors code with Chroma, a Go library, and the theme has colors for Chroma's class names
- This site is built with Node.js, and every dependency comes from npm
- The browser gets no Markdown parser, and no HTML from a README

### Goals

1. the same code has the same colors on both sites
1. nothing to color code is in the browser's download
1. a build never publishes code without its colors by accident

### Constraints & Considerations

- Chroma is not on npm
- The workflows build the site on every affected pull request, every day and after each release
- Code from a download runs in the build, so its content must be checked

### Options Considered

**Option 1: Chroma's command-line release**

- Summary: the build downloads the release once, checks its SHA-256 and runs it on each snippet
- Pros: the same library as in Hugo. About 3 MB. All 157 snippets of the repo gave the same result as Hugo 0.173.1
- Cons: a program from outside npm, with a version that someone must raise by hand

**Option 2: Hugo**

- Summary: install Hugo, and color the snippets with a small Hugo project
- Pros: the same result, always
- Cons: about 22 MB, and a second site generator for one step

**Option 3: A highlighter from npm, such as Shiki or highlight.js**

- Summary: color the snippets in the build with an npm package
- Pros: one more line in `package.json`, updated like the others
- Cons: it splits code in other places than Chroma, so some words get another color than on `www.andrewconnell.com`

## Decision

| Item | Description |
| --- | --- |
| Chosen Solution | Option 1 |
| Rationale | The same colors on both sites, with the smallest tool that gives them |
| Rejected Alternatives | Option 2 is larger for the same result. Option 3 does not match |
| Key Assumptions | GitHub keeps the release. `www.andrewconnell.com` stays on Hugo |
| Implementation Outline | `site/tools/chroma.mts` has the version and the checksums, and keeps the program in `site/.build/`. `site/tools/highlight.mts` stores a class and a length for each piece of code, and never HTML |
| Approval | 2027-01-01 |

## Consequences

Positive Impacts:

- Both sites use the same class names, so a change to the colors can be copied
- The text of a snippet cannot change, because only lengths are stored beside it

Trade-Offs:

- The first build and the first test on a computer, and each run on GitHub, need GitHub's releases
- Plugin pages are about 18% larger when compressed

Risks & Mitigations:

- A download that fails or was changed: three tries, then the build fails, and the live site stays as it was
- Hugo moves to another Chroma: the colors can then differ in places. `docs/site.md` says how to compare and raise the version

Follow-Up Actions:

- None

## References

- [Design](../superpowers/specs/issue-130-20270101-code-blocks-and-contents-design.md)
- Issue [#130](https://github.com/andrewconnell/heft-plugins/issues/130)
- ADR [0007](0007-site-generated-from-package-files.md)
