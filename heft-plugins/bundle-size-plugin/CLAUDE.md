# CLAUDE.md

Notes for work on `@andrewconnell/heft-bundle-size-plugin`. The rules for every plugin are in [`PLUGIN.md`](../../.claude/rules/PLUGIN.md), and the options are in [`README.md`](README.md).

## Files

- `src/BundleSizePlugin.ts`: connects to Microsoft's webpack task, and decides what fails the build
- `src/sizes.ts`: which files are bundles, and their names without a hash
- `src/baseline.ts`: reads, checks and writes the baseline file
- `src/report.ts`: the lines of the report
- `src/schemas/`: the options, which Heft checks before the plugin runs

## Decisions

- **It reads the sizes in webpack's `done` hook, and adds errors to `compilation.errors`.** The accessor's `onEmitStats` does not run in watch mode, and an error that is thrown in `done` makes watch mode wait forever. Whether webpack itself failed is noted earlier, in `afterEmit`, because webpack's `performance.hints` and other plugins add errors after that, when every file is written. How it connects to webpack is in ADR [0008](../../docs/adrs/0008-webpack-plugins-use-the-heft-accessor-hooks.md)
- **Two ways to find a hash in a name.** Webpack reports its own hashes with each file. In production, SPFx adds localized files itself, with `_` and an MD5 hash that webpack does not know, so a pattern finds that one. The pattern is used only then: a chunk's own name can look like a hash
- **SPFx adds every file twice,** in `dist` and as `../release/assets/…`. The second one is left out
- **Raw bytes, not gzip.** Node.js versions compress differently, so a gzip baseline would change with the computer that builds
- **A build writes the baseline only when it has no sizes for that kind of build.** Updating it means deleting the file. That needs no fourth option, and a normal build leaves nothing to commit
- **Locales come from Heft's own `--locales` parameter,** because SPFx then leaves the other localized files out
- **A limit for an unknown bundle is an error,** because a guard that turns itself off is worse than none
- **With `limits`, a build that could not be checked fails.** Microsoft's webpack task does not report an error that is only in a child compilation, and lets the build pass. In a production build webpack writes no files then, so there is nothing to check. A development build can write them, but the result is not complete. Without `limits`, the plugin only prints a line, because then it never fails a build for its sizes. When the compilation has errors of its own, Heft reports them, and the plugin adds nothing
- **With several configs, each error is listed twice.** Microsoft's webpack task does this with webpack's own errors too. This plugin adds each error once

## Tests

The tests run Microsoft's own webpack task, from `@rushstack/heft-webpack5-plugin`, on a `webpack.config.js` in a temporary folder, also in watch mode. That package and `webpack` are development dependencies only. A test config must set `output.path`, or webpack writes to this folder. A test has 60 seconds, because real builds and the file watcher can be slow on a busy computer. The watcher can also miss a change, so `edit` writes the file again. Test the order in which several configs end with the stand-in compilers, and not with the watcher.
