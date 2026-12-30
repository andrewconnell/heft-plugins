# CLAUDE.md

Notes for work on `@andrewconnell/heft-bundle-analyzer-plugin`. The rules for every plugin are in [`PLUGIN.md`](../../.claude/rules/PLUGIN.md), and the options are in [`README.md`](README.md).

## Files

- `src/BundleAnalyzerPlugin.ts`: decides whether a build gets a report and where, and adds the webpack plugin to each config
- `src/ReportPlugin.ts`: the webpack plugin, which decides after each build whether to write
- `src/writeReport.ts`: the only code that knows `webpack-bundle-analyzer`
- `src/webpack-bundle-analyzer.d.ts`: types for the part of it that is used. `@types/webpack-bundle-analyzer` brings a webpack of its own
- `src/schemas/`: the options, which Heft checks before the plugin runs

## Decisions

- **How it connects to webpack** is in ADR [0008](../../docs/adrs/0008-webpack-plugins-use-the-heft-accessor-hooks.md), and how it reports an error after the build is in ADR [0012](../../docs/adrs/0012-errors-after-a-webpack-build-go-on-the-compilation.md)
- **`analyzerMode: 'static'` and `openAnalyzer: false` are both needed.** The defaults of `webpack-bundle-analyzer` start a server and open a browser
- **`webpack-bundle-analyzer` gets a stand-in for the compiler,** with only what its `apply` uses. Its errors and messages then come back to this plugin. Its version is exact because of that: run the tests after you change it
- **`runIn` has the same values as in the other plugins that have it:** `production`, `development`, `all` and `none`. Keep them the same

## Tests

`src/webpackTask.spec.util.ts` runs Microsoft's own webpack task on a `webpack.config.js` in a temporary folder, in a normal build and in watch mode. A test config must set `output.path`, or webpack writes to this folder.

A test has 30 seconds, because a busy computer can take more than 5 to notice a changed file in watch mode.

`BundleAnalyzerPlugin.spec.ts` replaces what starts servers and programs for the whole file, and never puts it back. Keep it that way: `webpack-bundle-analyzer` opens a browser with its defaults, and a build can go on after its test timed out. A test that uses those defaults belongs in that file.
