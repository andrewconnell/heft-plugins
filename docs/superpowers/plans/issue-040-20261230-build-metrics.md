# Plan: build metrics plugin (#40)

Records the duration and result of every Heft command in `temp/build-metrics.json`. Nothing leaves the computer.

## What Heft offers

- A task plugin sees only its own run, and Heft skips it when an earlier task fails. A lifecycle plugin (`heftPlugins` in `heft.json`) gets `phaseStart`, `taskFinish` and `recordMetrics`, and Heft calls `recordMetrics` after a failed or cancelled build too. The hooks are the same in Heft 1.1.2 (SPFx 1.22) and 1.3.2 (SPFx 1.24)
- `phaseFinish` does not run for a phase with a failed task, so the phase's result and duration are read from its record at the end
- SPFx's clean deletes `temp/*.json` when the `build` phase starts. `toolStart` runs before that

## Steps

1. Scaffold, and turn the task plugin into a lifecycle plugin
1. `src/metricsFile.ts`: read, check, merge, trim, lock and replace the file. Tests with real files
1. `src/BuildMetricsPlugin.ts`: collect a build, keep the history through a clean. Tests with a fake lifecycle session
1. Test project: pass, failed build is recorded, history survives `--clean`, file that cannot be written, foreign file, bad options. SPFx 1.24 and 1.22
1. By hand in a real project: watch mode, Ctrl+C, two builds at once
1. README, RUNBOOK, ADR 0017 (lifecycle plugin), checks, pull request
