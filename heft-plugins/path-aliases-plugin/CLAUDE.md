# CLAUDE.md

Notes for work on `@andrewconnell/heft-path-aliases-plugin`. The rules for every plugin are in [`PLUGIN.md`](../../.claude/rules/PLUGIN.md), and the options are in [`README.md`](README.md).

## Files

- `src/PathAliasesPlugin.ts`: the Heft plugin. It connects to Microsoft's webpack task, writes the log, and leaves the aliases for Jest
- `src/aliases.ts`: reads `paths`, checks them, and finds the files that an import can mean. Webpack and Jest share it
- `src/AliasResolverPlugin.ts`: the webpack plugin that it adds
- `src/jestResolver.ts`: the package's `./jest-resolver` export, which Jest loads on its own
- `src/aliasesFile.ts`: the file in `temp/` between the two
- `src/schemas/`: the options, which Heft checks before the plugin runs

## Decisions

- **Why the resolvers change, and not the compiled files,** is in ADR [0019](../../docs/adrs/0019-path-aliases-are-resolved-in-webpack-and-jest.md)
- **`tsconfig.json` is read with the project's TypeScript,** which Heft finds in the project or its rig. So `extends`, comments and `baseUrl` mean the same as in the compiler, and the package needs no parser
- **Everything in `rootDirs` counts as source.** SPFx has the types of styles and images in `temp/`, and they belong to files in `lib`
- **The details of an error come from this plugin's own task.** TypeScript often fails on the same alias, and then the webpack task never runs. The error in the webpack task only points to it
- **Nothing is read again in watch mode,** except after an error. SPFx's TypeScript task does not read a changed `tsconfig.json` either (tried on 1.22 and 1.24)
- **The resolver taps `normal-resolve`.** `resolve.alias` runs before that, so the project's own aliases win. It goes on in `relative`, where no alias applies, so an alias such as `*` cannot match its own result
- **Every importing file outside the project counts as a package,** by its real path. Webpack resolves symlinks, so a linked package has no `node_modules` in its path. The output folder counts as the project, also when it is a symlink to another place
- **Webpack's own `tsconfig` setting is turned off.** Webpack 5.113 turns it on by default, and it finds the TypeScript files in `src`. SPFx 1.24 has 5.105, which has the setting and leaves it off, and 1.22 has 5.95, which rejects it in a config. It is therefore set on the resolver and not in the config
- **The Jest resolver has an export without conditions,** because Jest looks for `require`, and an `import` condition alone hides it. It is an ES module, which `require()` loads on every supported Node.js version. Never use a top-level `await` in what it imports
- **The Jest resolver knows `lib/resolver.js` of `@andrewconnell/jest-config-spfx`.** That file is not in the package's `exports`. The test project installs the published version, so it does not notice a change in this repo. `scripts/jest-resolver-contract.test.mts` does, on every pull request. When an installed version does not have the file, the resolver fails with a message that names both packages
- **The Jest resolver writes its own errors to the error output,** once for each project in each Jest process, and then throws them. Jest drops what a resolver throws, and reports another module that it cannot find. A unit test that calls `sync` does not show that: the test project has a case for it

## Tests

The tests run Microsoft's own webpack task, from `@rushstack/heft-webpack5-plugin`, on a `webpack.config.js` in a temporary folder, and then run the bundle. That package and `webpack` are development dependencies only. `aliases.spec.ts` compares the rules with `ts.resolveModuleName`. The test project proves Jest, the types of styles, and the project's own webpack files.
