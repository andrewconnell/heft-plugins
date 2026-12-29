---
number: "0006"
title: release-please releases each package from commit titles
status: Accepted
approval_date: 2026-12-29
---

# release-please releases each package from commit titles

## Context

Releases used Rush change files, a version typed into `package.json` and a tag pushed by hand. Agents merge many pull requests across more than twenty packages. Every step done by hand is one that an agent can forget, or do when it should not.

### Options considered

**Option 1: release-please, one pull request per package (chosen)**

- Pros: the version comes from commit titles, which a check already enforces. Publishing is one merge, and only Andrew does it. Slingshot works the same way
- Cons: a wrong commit title gives a wrong version

**Option 2: Rush change files and `rush publish`**

- Pros: built into Rush, and it can describe one change differently for each package
- Cons: a file in every pull request, and a version step that someone has to run

**Option 3: tags pushed by hand**

- Pros: nothing to set up
- Cons: the version, the tag and the changelog can disagree

## Decision

Option 1.

- Tags are `<package>-v<version>`, such as `heft-stylelint-plugin-v0.1.0`
- One workflow, `release.yml`, tags and publishes. npm trusts that file name
- The job that builds a package cannot publish, and the job that publishes does not build
- Rush no longer manages versions, so its version policies and change files are gone

## Consequences

**Positive**

- A release is a pull request that shows the version and the changelog before it happens

**Trade-offs**

- Renaming `release.yml` or its environment breaks publishing for every package until npm is updated
- A person sets up each new package on npm once, because npm accepts a trusted publisher only for a package that exists. A release candidate goes up first, so that the workflow can publish `0.1.0` itself

## References

- How to release: [`docs/releasing.md`](../releasing.md)
- Issue: #12
