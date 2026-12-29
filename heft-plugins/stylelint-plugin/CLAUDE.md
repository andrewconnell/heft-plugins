# CLAUDE.md

Notes for work on `@andrewconnell/heft-stylelint-plugin`. The rules for every plugin are in [`PLUGIN.md`](../../.claude/rules/PLUGIN.md), and the options are in [`README.md`](README.md).

## Files

- `src/StylelintPlugin.ts`: finds the config, runs Stylelint through its Node.js API, and sorts the results into errors and warnings
- `src/bundledConfig.ts`: the config for a project that has none. Projects can extend it as `@andrewconnell/heft-stylelint-plugin/config`
- `src/schemas/`: the options, which Heft checks before the plugin runs

## Decisions

- **The bundled config leaves out six rules.** Every file that the SPFx generator writes must pass. When a new SPFx version comes out, check its generator's stylesheets against the config
- **The plugin looks for a config only in the project folder.** Stylelint itself also looks in the folders above, which would make a build depend on the machine. `configFile` can point outside the project
- **Do not set `configBasedir` for a project's config.** It would let a project extend the plugin's dependencies without installing them, but it also moves the base of `ignoreFiles` and `overrides`, and rules then stop applying. Projects extend `@andrewconnell/heft-stylelint-plugin/config` instead, which works with pnpm too
- **Stylelint reports problems in three places:** `warnings`, `parseErrors` and `invalidOptionWarnings`. Read all three, or a build passes when it should fail
- **The invalid color in the test project is in a partial** (`_invalid-hex.scss`). Sass does not compile it, so only this plugin can fail the build
- **TypeScript stays on 5.9.** `ts-jest` needs a version below 7

## Tests

`npm test` runs real Stylelint on files in a temporary folder. Use it, not `heft test` alone: Stylelint is ESM only, and the script turns on Jest's ESM mode.
