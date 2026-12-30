# CLAUDE.md

Notes for work on `@andrewconnell/heft-webpack-plugins-plugin`. The rules for every plugin are in [`PLUGIN.md`](../../.claude/rules/PLUGIN.md), and the options are in [`README.md`](README.md).

## Files

- `src/WebpackPluginsPlugin.ts`: connects to Microsoft's webpack task, creates the plugins, and adds them to each config
- `src/loadPlugin.ts`: finds a package, loads it, and chooses the export
- `src/hideValues.ts`: takes the values of options out of an error's text
- `src/schemas/`: the options, which Heft checks before the plugin runs

## Decisions

- **How it connects to webpack** is in ADR [0008](../../docs/adrs/0008-webpack-plugins-use-the-heft-accessor-hooks.md)
- **A package is found with the rules of `require`, from the project's folder.** Most webpack plugins are CommonJS, and `require` also finds a file without its extension. An ESM-only package has no entry for `require`, so `import-meta-resolve` finds that one. Node.js can do it itself only behind a flag. `import()` then loads both kinds
- **`webpack` comes from Heft's `rigPackageResolver`,** as in Microsoft's webpack task. A plugin of webpack works only with the webpack that it belongs to, and with pnpm the project cannot find SPFx's webpack
- **It recognizes a plugin as a class with `apply` on its prototype.** That is how it chooses between exports, without calling one. A function that returns a plugin, and a class that sets `apply` in its constructor, look like any other function. They are used only as the default export of a package that has no plugin to see, or by their name
- **Every plugin is created before a config changes,** and each config of a list gets its own, with its own copy of the options. Many plugins keep the compiler that they were applied to
- **An error from a constructor or function is shown without the values of `options`,** and without the original error, whose stack repeats the message

## Tests

Jest finds and loads packages in its own way. So `WebpackPluginsPlugin.spec.ts` runs the compiled plugin from `lib/`, Microsoft's webpack task and the packages of a test in the module loader of Node.js. For that, the `test` phase in `config/heft.json` depends on `build`.

An object from the test itself belongs to Jest's world, and webpack refuses it. Create plugins and configs in the files of the test's project.
