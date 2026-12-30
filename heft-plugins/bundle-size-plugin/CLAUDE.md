# CLAUDE.md

Notes for work on `@andrewconnell/heft-bundle-size-plugin`. The rules for every plugin are in [`PLUGIN.md`](../../.claude/rules/PLUGIN.md), and the options are in [`README.md`](README.md).

## Files

- `src/BundleSizePlugin.ts`: connects to Microsoft's webpack task, and decides what fails the build
- `src/sizes.ts`: which files are bundles, and their names without a hash
- `src/baseline.ts`: reads, checks and writes the baseline file
- `src/report.ts`: the lines of the report
- `src/schemas/`: the options, which Heft checks before the plugin runs

## Decisions

- **It reads the sizes in webpack's `done` hook, and adds errors to `compilation.errors`.** The accessor's `onEmitStats` does not run in watch mode, and an error that is thrown in `done` makes watch mode wait forever. An earlier tap of the same hook notes whether webpack itself failed, because other plugins can add errors there too. How it connects to webpack is in ADR [0008](../../docs/adrs/0008-webpack-plugins-use-the-heft-accessor-hooks.md)
- **Two ways to find a hash in a name.** Webpack reports its own hashes with each file. SPFx adds localized files itself, with a hash of 32 characters that webpack does not know, so a pattern finds that one
- **SPFx adds every file twice,** in `dist` and as `../release/assets/…`. The second one is left out
- **Raw bytes, not gzip.** Node.js versions compress differently, so a gzip baseline would change with the computer that builds
- **A build writes the baseline only when it has no sizes for that kind of build.** Updating it means deleting the file. That needs no fourth option, and a normal build leaves nothing to commit
- **Locales come from Heft's own `--locales` parameter,** because SPFx then leaves the other localized files out
- **A limit for an unknown bundle is an error,** because a guard that turns itself off is worse than none

## Tests

The tests run Microsoft's own webpack task, from `@rushstack/heft-webpack5-plugin`, on a `webpack.config.js` in a temporary folder, also in watch mode. That package and `webpack` are development dependencies only. A test config must set `output.path`, or webpack writes to this folder.
