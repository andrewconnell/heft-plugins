# CLAUDE.md

Notes for work on `@andrewconnell/heft-version-sync-plugin`. The rules for every plugin are in [`PLUGIN.md`](../../.claude/rules/PLUGIN.md), and the options are in [`README.md`](README.md).

## Files

- `src/VersionSyncPlugin.ts`: compares the versions, writes the messages, and connects to Heft
- `src/versions.ts`: reads and orders versions
- `src/gitTag.ts`: finds the tag
- `src/heftCache.ts`: makes Heft and SPFx read `package.json` again
- `src/jsonFile.ts`: finds a string in a JSON file, and replaces only that string
- `src/schemas/`: the options, which Heft checks before the plugin runs

## Decisions

- **The task has a phase of its own, and `package-solution` depends on it too.** See ADR [0010](../../docs/adrs/0010-checks-before-the-build-get-their-own-phase.md). SPFx reads the version of web parts at the start of `build`, and `solution.version` in `package-solution`, which `npm run build` starts as a second Heft command
- **Only the exact pair `0.0.1` and `1.0.0.0` with the default options is a warning.** Andrew decided this on #41. With `fix` or `git-tag`, the person asked for more, so the pair is a difference like any other
- **The fourth number is ignored.** `package.json` has nothing to compare it with, and people need it to ship again without a new version, and to tell a prerelease from its release
- **Not four numbers is a difference.** SPFx packs `1.2.3` and `1.2` without a complaint, because the dots in the pattern of its schema are not escaped. It refuses a suffix such as `-beta.1`
- **After a fix of `package.json`, the plugin clears Heft's cache of it.** Heft reads the file before any task runs, and SPFx gets the same frozen object. Without this, web parts with `"version": "*"` have the old version in that build. The cache is in Heft's own copy of `@rushstack/node-core-library`, so `heftCache.ts` loads that copy, and then checks that Heft has the new version. In watch mode it tries again until that is so. The `git-tag` case of the test project proves it
- **The highest tag in the history, and not the nearest one.** After a fix on an old release branch is merged to `main`, the nearest tag can be that of the old release
- **`git for-each-ref`, and not `git tag`.** The output of `git tag` depends on the user's settings. Git runs without a shell
- **`fix` replaces characters in the text,** and never writes JSON from an object, so that comments and formatting stay. It writes a temporary file and renames it, because `writeFile` empties the file first. A rename ignores links and read-only files, so `jsonFile.ts` resolves the link and checks the access before
- **`fix` can lower a version, with a warning.** It follows the source. An error never suggests `fix` when that would lower a version, such as after a raise that has no tag yet. What counts as lower is looser than what counts as equal: `2.0` and `v2.0.0` are higher than `1.0.0`, because SPFx packs such a `solution.version` too

## Tests

- `gitTag.spec.ts` makes repos in the temporary folder. Two empty commits with the same parent and message in one second are the same commit, so give each its own message
- `test-projects/version-sync-plugin/git-tag/repo.git` is a bare Git repo with one empty commit and the tag `v2.3.4-beta.1`. The cases select it with `GIT_DIR`
