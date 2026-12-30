---
number: "0014"
title: Replace the plugin of a rig task, and keep the task
status: Proposed
---

# Replace the plugin of a rig task, and keep the task

## Context

The ESLint plugin (#35) takes the place of a task in Microsoft's rig. Nobody had shown that a project can turn off such a task without a copy of the rig's `heft.json` or a patch in `node_modules`.

- In SPFx 1.22.2 and 1.24.2, linting is a task of its own, `lint`, with the plugin `@rushstack/heft-lint-plugin`. It depends on `typescript`, and no other task depends on it
- Heft merges a project's `config/heft.json` with the file it extends, down to the options of each task. `null` removes a value of the parent, and `"$<name>.inheritanceType": "replace"` replaces it. Both are features of `@rushstack/heft-config-file`
- Both were tried in real builds of both SPFx versions. Every other task ran. With `null`, the only files missing were the lint log and the lint cache

### Options considered

**Option 1: keep the task `lint`, and replace its plugin (chosen)**

- Pros: one entry turns the old plugin off and the new one on, so a project cannot have only half. The task keeps its place after `typescript`, and tasks that depend on `lint` still work
- Cons: needs the line `"$taskPlugin.inheritanceType": "replace"`, which is easy to forget

**Option 2: `"lint": null`, and a new task**

- Pros: only plain JSON
- Cons: two entries. With only the first, nothing lints. With only the second, everything is linted twice. The new task must repeat `taskDependencies`, and a task that depends on `lint` breaks

**Option 3: a copy of the rig's `heft.json`, or a rig of our own**

- Pros: full control
- Cons: every SPFx update can break it

## Decision

Option 1, for every plugin that takes the place of a rig task.

- The plugin's schema does not accept the options of the plugin that it replaces. A forgotten `replace` line then fails the build, and does not go unnoticed
- When the plugin skips a build, it says that nothing else does the work

## Consequences

**Positive**

- To undo it, remove the entry. The rig's task is back

**Trade-offs**

- What the old plugin adds to the command line is gone, such as `--fix`, and so are the files that it wrote
- It depends on the name of the task in Microsoft's rig

**Follow-up**

- When a new SPFx version comes out, check the name of the task and of its options. The test project of the ESLint plugin fails if the SPFx lint task runs again

## References

- Issue: #35
- Design: [`issue-006-20261228-plugin-rollout-design.md`](../superpowers/specs/issue-006-20261228-plugin-rollout-design.md)
