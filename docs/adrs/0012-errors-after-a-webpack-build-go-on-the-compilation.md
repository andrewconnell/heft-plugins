---
number: "0012"
title: Errors after a webpack build go on the compilation
status: Accepted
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
- Do not call `stats.hasErrors()` in `done`. It is also true when the bundles are fine and another plugin, or webpack's own `performance.hints: 'error'`, has added an error about them. Plugins would then switch each other off
- Look for errors in `afterEmit` instead, at stage `Number.MIN_SAFE_INTEGER`, which is right after webpack wrote the bundles. Webpack does not run that hook when it writes nothing because of errors, as in a production build, so set the value to `true` in `compile` first. A development build writes its bundles in spite of errors, and `afterEmit` finds those
- Use `compilation.getStats().hasErrors()` there, and not `compilation.errors.length`, which leaves out the errors of child compilations
- Never add an error before `done`
- When webpack has errors, stop and log one line that says so: the bundles are missing or incomplete
- Keep that value per compiler, inside `apply`. Each config in a list has its own `stats`. In watch mode, `compile` sets the value again in each round
- In watch mode, compare `stats.hash` with the last round. Webpack also runs when a file was saved without a change
- Name the plugin's option in the message, because `[build:webpack]` does not say where it comes from

```ts
apply(compiler: Compiler): void {
  let webpackFailed = true;
  compiler.hooks.compile.tap(TAP_NAME, () => {
    webpackFailed = true;
  });
  compiler.hooks.afterEmit.tap({ name: TAP_NAME, stage: Number.MIN_SAFE_INTEGER }, (compilation) => {
    webpackFailed = compilation.getStats().hasErrors();
  });
  compiler.hooks.done.tapPromise(TAP_NAME, async (stats) => {
    if (webpackFailed) {
      terminal.writeLine('Did not …: webpack has errors');
      return;
    }
    try {
      await work(stats);
    } catch (error) {
      stats.compilation.errors.push(new Error('… The "optionName" option is …'));
    }
  });
}
```

## Consequences

**Positive**

- One way for each plugin that works on the result of a build
- Plugins do not depend on their order: each one does its work when another has added an error
- After an error, watch mode tries again on the next change

**Trade-offs**

- The plugin is part of the webpack config, so a project's `config/spfx-customize-webpack.js` can remove it
- An error that a plugin adds before the bundles are written, such as a lint error, counts as a webpack failure

## References

- Issues: #22, #25
- ADR: [0008](0008-webpack-plugins-use-the-heft-accessor-hooks.md)
