---
number: "0026"
title: Plugins share code as copies that a check keeps the same
status: Accepted
approval_date: 2027-01-01
---

# Plugins share code as copies that a check keeps the same

## Context

The App Configuration plugin (#34) needs the sign-in, the request and the handling of variables of the Key Vault plugin (#33), and its test helpers. The plugin that uploads source maps (#30) needs some of them. The rollout design says that a helper moves to a shared package when a second plugin needs it. That was written before there was one.

- It is about 200 lines of code and 200 lines of test helpers, in five files
- The code handles tokens, so a fix must reach every plugin that has it, and its users
- Each new npm package needs a first publish by hand, in two steps (`docs/releasing.md`)
- release-please releases a package when a commit changes a file in its folder. It can leave out paths (`exclude-paths`), and cannot add one from another folder
- TypeScript compiles each plugin by itself. Nothing in this repo bundles

### Options considered

**Option 1: a published package in `packages/`**

- Pros: the usual way. One copy of the code
- Cons: one more first publish. `PLUGIN.md` asks for a README, a runbook, a test project in SPFx and a page on the site, for code that no SPFx developer uses by itself. Its functions become a public API with versions. A fix needs two releases, in order: the package, and then each plugin that pins it. The test helpers cannot be in it, because compiled tests do not go to npm

**Option 2: a private Rush project, built into each plugin**

- Pros: one copy of the code. Nothing to publish. Rush and `scripts/affected.mts` see which plugins depend on it
- Cons: needs a bundler, or a step that copies files before each build and test. **A fix changes no file in a plugin's folder, so release-please releases nothing,** and nobody notices. Each fix would need a second change in every plugin

**Option 3: plain copies**

- Pros: nothing to build or publish. A fix in every copy is one commit, and release-please releases every plugin that it changes. `scripts/affected.mts` tests the same plugins, without a change
- Cons: copies drift apart, and a fix can miss one

**Option 4: copies, and a check that they are the same (chosen)**

- Pros: as option 3, and a copy that differs fails every pull request. One command copies a change
- Cons: the same text is in the repo more than once

## Decision

Option 4. `scripts/shared-code.mts` lists the shared files, and the plugins that have each. `scripts/shared-code.test.mts` compares them on every pull request.

- Change the file in one plugin, and run `node scripts/shared-code.mts <plugin folder>` to copy it to the others
- A plugin that needs one of the files copies it, and adds its folder to the list for that file. It can take some files and not others
- A plugin that needs a different version has its own file, and is in `OWN_VERSIONS` with the reason. The test fails for a plugin that has a file with a shared path and is in neither list, so that a fix cannot miss it
- A shared file knows nothing about one service. What differs is a parameter

## Consequences

**Positive**

- A fix to the sign-in is one commit that tests and releases each plugin
- No extra package for Andrew to publish, and none for users to install
- #30 can add its name for the files that it has unchanged

**Trade-offs**

- A commit for one plugin that changes a shared file is in the changelog of the others too
- A change for one plugin makes a release of the others
- With many plugins or much more code, option 1 is better. Look at it again when a shared file has five users

## References

- Issues: #30, #33, #34
- ADR [0004](0004-one-package-and-version-per-plugin.md), ADR [0006](0006-release-please-per-package.md), ADR [0021](0021-plugins-that-load-from-azure-sign-in-with-azure-identity.md)
- [release-please's settings](https://github.com/googleapis/release-please/blob/main/docs/manifest-releaser.md)
