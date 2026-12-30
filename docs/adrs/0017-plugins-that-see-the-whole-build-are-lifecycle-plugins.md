---
number: "0017"
title: Plugins that see the whole build are lifecycle plugins
status: Proposed
---

# Plugins that see the whole build are lifecycle plugins

## Context

The build metrics plugin (#40) records how long each build took and whether it failed. Every plugin before it is a task plugin, in `phasesByName` of `heft.json`. This was read from Heft's code and tried on Heft 1.1.2 (SPFx 1.22) and 1.3.2 (SPFx 1.24).

- A task plugin has hooks for its own run only. It gets no result or duration of another task
- Heft skips a task when one that it depends on fails, and it never starts the next phase
- A lifecycle plugin, in `heftPlugins` of `heft.json`, has public hooks for the start of Heft, for each phase and task, and for the end of the build. The end, `recordMetrics`, also runs after a failed or cancelled build
- SPFx's clean runs at the start of the `build` phase, and deletes `temp/*.json`

### Options considered

**Option 1: a lifecycle plugin (chosen)**

- Pros: sees every phase and task, also in a failed build. Runs before the clean
- Cons: its entry in `heft.json` is in another place than that of the other plugins

**Option 2: a task plugin that runs last**

- Pros: the same `heft.json` entry as the other plugins
- Cons: does not run when a build fails, and does not know the durations

**Option 3: read the output of Heft in a wrapper command**

- Pros: needs no hooks
- Cons: people must change their scripts, and the text of the output is not an interface

## Decision

Option 1, for this plugin and for every later one that needs the result of the whole build. A plugin that does one piece of work stays a task plugin.

- **Use `toolStart` for work before the clean,** and to fail early. An exception there fails Heft before the first phase
- **Do not rely on `phaseFinish`.** Heft does not call it for a phase in which a task failed. Keep the record that `phaseStart` gives, and read its duration and result in `recordMetrics`
- **In `recordMetrics`, throw to fail a build that passed.** Heft has decided the result by then, so an error in the plugin's logger does not change it. After a failed build, and in watch mode, log the error instead: an exception hides Heft's summary, or ends watch mode
- **Copy named fields from `metricData`.** It also has the values of the command line

## Consequences

**Positive**

- `heftPlugins` in a project is added to the list of the rig that it extends, so nothing of SPFx's is lost
- `scripts/plugin-rules.mts` and the site already read `lifecyclePlugins`, so they need no change

**Trade-offs**

- The template and its `fakeHeft.spec.util.ts` are for task plugins. A lifecycle plugin replaces both by hand
- A lifecycle plugin runs for every Heft command that has phases, and not only for `heft build`
- `heft clean` runs no plugins, so a plugin cannot protect its files from it

**Follow-up**

- Add a lifecycle template when a second plugin needs one

## References

- Issue: #40
- ADR [0008](0008-webpack-plugins-use-the-heft-accessor-hooks.md), for plugins that work with webpack
