# CLAUDE.md

Notes for work on `@andrewconnell/heft-define-plugin`. The rules for every plugin are in [`PLUGIN.md`](../../.claude/rules/PLUGIN.md), and the options are in [`README.md`](README.md).

## Files

- `src/DefinePlugin.ts`: the Heft plugin. It connects to Microsoft's webpack task, and writes the log
- `src/values.ts`: reads the environment and the env file, and checks the options that the schema cannot check
- `src/EnvironmentValuesPlugin.ts`: the webpack plugin that it adds, and the search for names that are set twice
- `src/schemas/`: the options, which Heft checks before the plugin runs

## Decisions

- **How it connects to webpack** is in ADR [0008](../../docs/adrs/0008-webpack-plugins-use-the-heft-accessor-hooks.md)
- **`DefinePlugin` comes from `compiler.webpack`,** which webpack gives to every plugin that it starts. It is the webpack that SPFx runs, so the package needs none, and does not have to find it
- **Values are in a private field.** Another plugin can print the config, as the config dump does. The names are private too
- **A name that is set twice fails the build.** Webpack uses the first one and only warns, and the details of that warning have both values. The check is in `onAfterConfigure`, because the project's own files change the config last
- **`JSON.stringify` makes every value a string.** `DefinePlugin` puts its text in the bundle as code
- **`map` names are checked in `values.ts`, not in the schema,** because Heft's message for a wrong property name does not say which one it is
- **The env file is read by Node.js,** with `parseEnv` from `node:util`. It has no parse errors. It takes everything before the first `=` of a line for the name, so `NAME: a=b` gives the name `NAME: a`, which has a part of the value
- **No message has text from the env file.** `NAMEabc==` gives a name that looks real, so a pattern cannot tell. A name is shown only when the environment or an option has it too, and the others are counted (`listNames`). The config that other plugins can print has no names for the same reason. Keep it so, and test it for every new message
- **A webpack plugin that creates a `DefinePlugin` in its own `apply` is not noticed,** because nothing in the config shows it. The README says so

## Tests

The tests run Microsoft's own webpack task, from `@rushstack/heft-webpack5-plugin`, on a `webpack.config.js` in a temporary folder, and then run the bundle. That package and `webpack` are development dependencies only.
