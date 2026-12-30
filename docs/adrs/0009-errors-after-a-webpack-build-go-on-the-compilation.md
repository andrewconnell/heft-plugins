---
number: "0009"
title: Errors after a webpack build go on the compilation
status: Proposed
---

# Errors after a webpack build go on the compilation

## Context

ADR [0008](0008-webpack-plugins-use-the-heft-accessor-hooks.md) covers plugins that read or change the webpack config. Some plugins work on the result of the build instead, such as the bundle analyzer (#22) and the bundle size guard (#25). They must run after webpack, in normal builds and in watch mode, and must be able to fail the build.

- The accessor's `onEmitStats` hook gives the result, but Microsoft's webpack task calls it only in normal builds
- In watch mode, the task waits for its own tap on webpack's `done` hook. An error that another plugin throws in that hook comes first and stops it, so Heft waits forever. A test of #22 showed this
- Heft clears the messages of a plugin's own task when that task starts, which can be after webpack ran

### Options considered

**Option 1: a webpack plugin that taps `done`, and adds its errors to `stats.compilation.errors` (chosen)**

- Pros: the same code in every kind of build. Heft reports the errors as those of webpack, and watch mode goes on
- Cons: the messages start with `[build:webpack]`, and not with the name of the plugin's task

**Option 2: `onEmitStats`**

- Pros: does not change the config
- Cons: does nothing in `heft start` and `heft build-watch`

**Option 3: a task that runs after `webpack` and reads the files**

- Pros: messages have the name of the task
- Cons: needs `taskDependencies` in `heft.json`, and has no access to the modules in a bundle

## Decision

Option 1.

- Add the webpack plugin in `onConfigure`, to every config when there is a list. Give each config a new `plugins` array, because configs can share one
- Tap `done`, and never throw or reject there. Add an `Error` to `stats.compilation.errors` to fail the build
- Return early when `stats.hasErrors()`: webpack may not have written the bundles
- In watch mode, compare `stats.hash` with the last round. Webpack also runs when a file was saved without a change
- Name the plugin's option in the message, because `[build:webpack]` does not say where it comes from

## Consequences

**Positive**

- One way for each plugin that works on the result of a build
- After an error, watch mode tries again on the next change

**Trade-offs**

- The plugin is part of the webpack config, so a project's `config/spfx-customize-webpack.js` can remove it

## References

- Issues: #22, #25
- ADR: [0008](0008-webpack-plugins-use-the-heft-accessor-hooks.md)
