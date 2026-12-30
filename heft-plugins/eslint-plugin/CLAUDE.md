# CLAUDE.md

Notes for work on `@andrewconnell/heft-eslint-plugin`. The rules for every plugin are in [`PLUGIN.md`](../../.claude/rules/PLUGIN.md), and the options are in [`README.md`](README.md).

## Files

- `src/EslintPlugin.ts`: finds the project's ESLint and config, decides when to lint, and sorts the results into errors and warnings
- `src/lintWorker.ts`: runs ESLint once, in a worker thread
- `src/schemas/`: the options, which Heft checks before the plugin runs

## Decisions

- **How it turns off the SPFx lint task** is in ADR [0014](../../docs/adrs/0014-replace-the-plugin-of-a-rig-task.md)
- **Every lint has a new worker thread.** In one process, `@typescript-eslint/parser` keeps the types of files that ESLint has not read again. A function in one file that became `async` was not reported in the file that calls it. Node.js also keeps the config and what it loads. The last watch test fails without the worker
- **Watch mode obeys `abortSignal`.** Heft waits for every task before it starts the next round, so a lint that goes on would hold up Sass, TypeScript and webpack. Ending the worker also ends a rule that is still busy
- **A production build that `runIn` skips gets a real warning,** which Heft repeats in its summary. On SPFx 1.22 and 1.24 it changes neither the exit code nor whether the package is made
- **Every lint checks every file.** ESLint's own cache does not know that a result can depend on another file
- **ESLint is a development dependency only.** The tests need versions 8, 9 and 10. Never make it a dependency or a peer dependency: the version belongs to SPFx
- **With an `.eslintrc`, only TypeScript files are linted.** SPFx 1.22's config reports `define` in the `loc/*.js` files that its generator writes. The SPFx lint task does not read those either
- **`failOn` has the same values as in the stylelint plugin**

## Tests

The tests run real ESLint on files in a temporary folder. In the tests, the worker is the `.ts` file, and Node.js strips its types. So `src/lintWorker.ts` can import only types, and no other file of the plugin.
