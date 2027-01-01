---
number: "0010"
title: Checks that must come before the build get their own phase
status: Accepted
---

# Checks that must come before the build get their own phase

## Context

The environment validator (#28) must stop a build before anything is compiled. Heft runs the tasks of a phase side by side unless one depends on another. The `build` phase of SPFx's rig has five tasks without dependencies in SPFx 1.22, such as `copy-javascript` and `configure-webpack`, and six in 1.24.

### Options considered

**Option 1: a phase of its own, that `build` depends on (chosen)**

- Pros: the same in every SPFx version. Heft adds the project's `phaseDependencies` to the rig's. The check can run alone, as `heft check-env`
- Cons: the `heft.json` entry has two parts, and other plugins have one

**Option 2: a task in `build`, with an entry in the project for each rig task that must wait**

- Pros: one phase
- Cons: the project repeats names of tasks in Microsoft's rig. A new SPFx version can add a task that does not wait

**Option 3: a lifecycle plugin, which runs before every phase**

- Pros: one short entry in `heftPlugins`
- Cons: also runs for commands that compile nothing, such as `heft package-solution`. In watch mode it runs once

## Decision

Option 1. The phase is `check-env`, and the project's `build` phase gets `"phaseDependencies": ["check-env"]`.

## Consequences

**Positive**

- When the check fails, Heft does not start `build`, or `test`, which depends on it. Tested on SPFx 1.22.2 and 1.24.2

**Trade-offs**

- `--clean` cleans each phase as it starts. After a check that failed, the old `dist` is still there
- A variable that a task in `build` sets comes too late for the check. A plugin that loads variables for the check must run in `check-env`, before it

**Follow-up**

- The setup command (#43) and the rig (#45) must be able to add a phase, and not only a task

## References

- Issue: #28
- Design: [`issue-006-20261228-plugin-rollout-design.md`](../superpowers/specs/issue-006-20261228-plugin-rollout-design.md)
