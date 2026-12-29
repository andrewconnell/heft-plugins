---
number: "0008"
title: Webpack plugins use the accessor hooks of Microsoft's webpack task
status: Proposed
---

# Webpack plugins use the accessor hooks of Microsoft's webpack task

## Context

About ten planned plugins read or change the webpack config of an SPFx project. The rollout design named one public way to do that, and nobody had tried it from a third-party plugin. #21 tried it on SPFx 1.22.2 and 1.24.2.

- In both versions the `webpack` task in SPFx's rig is the plugin `webpack5-plugin` from `@rushstack/heft-webpack5-plugin` (1.2.2 and 1.3.30)
- `taskSession.requestAccessToPluginByName` gives its accessor to any task in the same phase
- SPFx's own plugins use the same accessor. SPFx creates the config in `onLoadConfiguration`, and changes it in `onConfigure`. The project's `config/webpack-patch.json` runs at stage `Number.MAX_SAFE_INTEGER - 1000`, and its `config/spfx-customize-webpack.js` at `Number.MAX_SAFE_INTEGER`

### Options considered

**Option 1: the accessor hooks (chosen)**

- Pros: public and typed, the same in both SPFx versions, needs no change to the project's own webpack files
- Cons: depends on the package and plugin name in Microsoft's rig

**Option 2: `config/spfx-customize-webpack.js` or a webpack patch file**

- Pros: documented for SPFx projects
- Cons: a file in the project that the plugin would have to create or edit, which is what these plugins are meant to avoid

**Option 3: replace the rig's webpack task**

- Pros: full control
- Cons: every SPFx update can break it

## Decision

Option 1.

- **Change the config in `onConfigure`,** at the default stage. The project's own patch and customization files then run later and have the last word. Change the object that the hook gives you: what a tap returns is ignored
- **Read the final config in `onAfterConfigure`,** at stage `Number.MAX_SAFE_INTEGER`. Never change it there. The hook is an `AsyncParallelHook`: a stage decides when a tap starts, and no tap waits for another. A change that a tap makes there after an `await` is missed by the plugins that read the config
- **Expect one config or a list of them.** When there is no config, neither hook runs
- **Throw an error from the hook to fail the build.** It fails the `webpack` task. Do not report it with the plugin's own `logger.emitError`: Heft clears a task's messages when that task starts, which can be after the webpack task ran
- **Do not expect the callback.** Heft never calls it when the phase has no webpack task. Say so in `run`, and let the build pass
- **Do not depend on webpack.** The accessor's types are a development dependency

## Consequences

**Positive**

- A webpack plugin works without `taskDependencies`, so its `heft.json` entry stays short
- In watch mode the config is loaded once, so the hooks run once. After an error they run again in the next round

**Trade-offs**

- A change to the config needs a restart of `heft start`
- Nothing in these hooks shows webpack's defaults, or what a webpack plugin changes when webpack starts it
- Two plugins that tap `onConfigure` at the same stage run in the order of their tasks. A plugin that needs another order must set a stage

**Follow-up**

- When a new SPFx version comes out, check the name of the webpack plugin in its rig. The test projects of the webpack plugins fail if it changed

## References

- Issue: #21
- Design: [`issue-006-20261228-plugin-rollout-design.md`](../superpowers/specs/issue-006-20261228-plugin-rollout-design.md)
