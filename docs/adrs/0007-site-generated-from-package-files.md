---
number: "0007"
title: The site is generated from the package files
status: Proposed
---

# The site is generated from the package files

## Context

The catalog site shows more than twenty plugins that agents build in parallel. Text that is written a second time for the site goes stale, and a shared file that every plugin must edit causes merge conflicts.

### Options considered

**Option 1: generate every page from the plugin's own files (chosen)**

- Pros: one source for the README, npm and the site. A new plugin needs no change in `site/`
- Cons: READMEs must keep a fixed structure, and use only the Markdown that the site can show

**Option 2: a content file per plugin in `site/`**

- Pros: the page can say something other than the README
- Cons: two texts to keep equal

## Decision

Option 1.

- A plugin names its `category` in `package.json`. Everything else comes from the README, the options schema, the runbook and npm
- The build fails when a README breaks the structure, on the pull request that changes it
- The Markdown becomes data at build time, and never HTML in the page
- npm decides whether a plugin is on the site. When npm does not answer, the plugin stays and only its numbers are left out

## Consequences

**Positive**

- A plugin's page cannot disagree with its README

**Trade-offs**

- The site job runs on a pull request that changes the site or a file that it shows
- The site can describe a change on `main` before it is released

## References

- How the site works: [`docs/site.md`](../site.md)
- Issue: #17
