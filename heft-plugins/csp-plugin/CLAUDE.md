# CLAUDE.md

Notes for work on `@andrewconnell/heft-csp-plugin`. The rules for every plugin are in [`PLUGIN.md`](../../.claude/rules/PLUGIN.md), and the options are in [`README.md`](README.md).

## Files

- `src/CspPlugin.ts`: checks the option, reads `cdnBasePath`, and connects to Microsoft's webpack task
- `src/ScriptOriginsPlugin.ts`: the webpack plugin that reads the manifests and modules of a build
- `src/scriptUrls.ts`: finds script addresses in the code of one module
- `src/declared.ts`: reads and compares the entries of `declared`
- `src/report.ts`: the messages, and Microsoft's own origins

## Decisions

- **How it connects to webpack** is in ADR [0008](../../docs/adrs/0008-webpack-plugins-use-the-heft-accessor-hooks.md)
- **It reads in `emit` and reports in `done`.** After `emit`, webpack drops the text of the bundles. Errors go on the compilation in `done`: an error that is thrown there stops watch mode
- **Webpack's own errors are read in a very early `done` tap.** A later `stats.hasErrors()` is also true when another plugin has added an error
- **Externals come from the manifests, and not from `config/config.json`.** SPFx writes only the externals that a bundle imports, and the package has only the manifests
- **It parses each module, and not the bundle.** A module has a file name to show and names that make sense. An address counts only when its host is also in the text of the bundle, which leaves out the unused code of a production build
- **Fewer reports rather than a complete list.** An address counts when code loads it, or when it ends in `.js`. Before you add a rule, run `findScriptUrls` on the `node_modules` of an SPFx project. In December 2026 it found something in 3 packages of 50,000 files
- **`declared` compares origins, and not paths.** The issue asks for origins, and a part of a path is often known only at run time

## Tests

The tests run Microsoft's own webpack task, from `@rushstack/heft-webpack5-plugin`, on a `webpack.config.js` in a temporary folder. That package and `webpack` are development dependencies only. A test config must set `output.path`, or webpack writes to this folder. No test contacts a host.
