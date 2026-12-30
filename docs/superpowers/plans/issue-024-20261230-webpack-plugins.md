# Webpack plugin loader: plan

Issue: #24. The issue is the design.

## Behavior

- `plugins` is a list of `{ package, export?, options? }`. The plugins are added in `onConfigure`, at the default stage (ADR 0008), after the plugins that are there
- A package is resolved from the SPFx project's folder with `require` rules first, and with `import` rules when the package has no entry for `require` (ESM-only)
- `webpack` and `webpack/…` are resolved with Heft's `rigPackageResolver`, which is how Heft finds the webpack that runs the build. So webpack's own plugins work, also with pnpm
- Without `export`: the default export, or the only plugin among the named exports. More than one is an error that lists them
- Each webpack config gets its own instances, and each instance its own copy of `options`
- Every entry that fails is in one error, by its place in the list and its package. Nothing is added when one fails
- Values from `options` are never logged. They are replaced in the message of a constructor that throws
- No options: one line that names `plugins`, and the build passes. No webpack task in the phase: one line, and the build passes
- Development, production and watch builds do the same. In watch mode the config is loaded once, so the plugins are created once

## Steps

1. Scaffold, options schema and interface
1. Tests, then the code: resolve and choose an export, hide values, add to the config. The tests run the compiled plugin in Node.js's own module loader, because Jest resolves packages differently
1. Test project: pass cases with `webpack` and `webpack-merge`-style packages that SPFx installs, fail cases for a package that is not installed, a constructor that throws and a misspelled option. SPFx 1.24 and 1.22
1. README, RUNBOOK, `category`, CLAUDE.md
1. All checks, delete this plan, pull request
