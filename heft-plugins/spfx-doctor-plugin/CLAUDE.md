# CLAUDE.md

Notes for work on `@andrewconnell/heft-spfx-doctor-plugin`. The rules for every plugin are in [`PLUGIN.md`](../../.claude/rules/PLUGIN.md), and the options and findings are in [`README.md`](README.md).

## Files

- `src/findings.ts`: the IDs, and the `ignore` option
- `src/packages.ts`: compares the installed packages with what the installed SPFx packages ask for
- `src/sass.ts`: finds `@import` in the project's Sass files
- `src/bundles.ts`: reads webpack's result, and finds what does not belong in a bundle
- `src/BundlePlugin.ts`: the webpack plugin that runs those checks after each build
- `src/SpfxDoctorPlugin.ts`: the Heft plugin, which reports or fails

## Add a finding

- **It must be right nearly every time.** A new project from every template of the SPFx generator must have no findings, in each supported SPFx version. Leave out a check that guesses
- **Take versions from the installed packages.** A table in the plugin gets old with each SPFx release
- **An ID never changes,** because projects have it in `ignore`. Add it to `FINDING_IDS`, the README and a test

## Decisions

- **How it connects to webpack** is in ADR [0008](../../docs/adrs/0008-webpack-plugins-use-the-heft-accessor-hooks.md)
- **Errors about the bundle go in `stats.compilation.errors`, and never throw.** An error that is thrown in webpack's `done` hook stops it before Heft's own tap, and watch mode waits forever
- **Whether webpack failed is read at the very start of `afterEmit`.** Later in that hook webpack's `performance.hints: 'error'` adds an error, and other plugins add theirs in `done`. The bundles are there, so this check must still run. A build that writes nothing never gets to `afterEmit`
- **The externals are read in `onConfigure` at the default stage.** The project's own files change the config later. That is how the plugin sees that React was taken out
- **Imports are read in `afterOptimizeDependencies`.** After that, webpack joins modules in production builds, and who imports what is lost
- **Only the entry file of React counts as a copy of React.** `react-dom/server` and `react/jsx-runtime` are not in what SharePoint loads. For `@microsoft/sp-*` every file counts, because these packages keep state
- **`@import` counts only when the installed Sass deprecates it.** Two templates of SPFx 1.22 use it, and the Sass of that version has no warning to hide
- **Findings are lines, and not Heft warnings.** Heft clears a task's warnings when that task starts, which can be after webpack ran

## Tests

The tests run Microsoft's own webpack task, from `@rushstack/heft-webpack5-plugin`, on a `webpack.config.js` in a temporary folder. That package and `webpack` are development dependencies only. The test project uses packages that the build tools of every SPFx project install in two versions, because a case cannot install its own.
