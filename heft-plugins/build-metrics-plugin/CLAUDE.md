# CLAUDE.md

Notes for work on `@andrewconnell/heft-build-metrics-plugin`. The rules for every plugin are in [`PLUGIN.md`](../../.claude/rules/PLUGIN.md), and the options and the file's format are in [`README.md`](README.md).

## Files

- `src/BuildMetricsPlugin.ts`: collects a build from Heft's hooks, and keeps the history through a clean
- `src/metricsFile.ts`: checks, merges and replaces the file, for one process at a time
- `src/fakeHeft.spec.util.ts`: a stand-in for Heft's lifecycle. It differs from the template's, which is for task plugins

## Decisions

- **Why it is a lifecycle plugin** is in ADR [0017](../../docs/adrs/0017-plugins-that-see-the-whole-build-are-lifecycle-plugins.md)
- **Watch mode is not recorded.** In SPFx 1.22 and 1.24, one saved file gave up to three rounds of 10 to 70 ms, and the first round of `heft start` was always cancelled and run again. That fills 50 builds in minutes, with numbers that say nothing
- **Only named fields go into the file.** Heft's `metricData` also has the values of the command line and the computer's processor. Never write the whole object
- **A file with other content is never replaced,** because `outputFile` can name one by mistake, such as `package.json`
- **A new field does not raise `FORMAT_VERSION`,** and entries with unknown fields are kept as they are. A higher version in the file fails the build, so raise it only when scripts would break

## Tests

Git ignores `temp` folders. A new file for the test project in a folder such as `with-history/temp` needs `git add -f`, or it is missing in CI.
