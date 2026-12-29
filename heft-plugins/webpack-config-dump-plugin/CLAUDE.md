# CLAUDE.md

Notes for work on `@andrewconnell/heft-webpack-config-dump-plugin`. The rules for every plugin are in [`PLUGIN.md`](../../.claude/rules/PLUGIN.md), and the options are in [`README.md`](README.md).

## Files

- `src/WebpackConfigDumpPlugin.ts`: connects to Microsoft's webpack task, and writes the file
- `src/toJson.ts`: turns a config into text, and decides by a setting's name what to hide
- `src/secrets.ts`: which names are secret, and which texts
- `src/schemas/`: the options, which Heft checks before the plugin runs

## Decisions

- **How it connects to webpack** is in ADR [0008](../../docs/adrs/0008-webpack-plugins-use-the-heft-accessor-hooks.md)
- **The writing happens inside the webpack task, and not in this task's `run`.** Running after webpack would need `taskDependencies`, and Heft skips a task when the one before it fails. That is when people need the file
- **Hide too much rather than too little.** The values of `DefinePlugin` are hidden even when they are harmless, because the plugin cannot tell. A text that mentions a secret is hidden as a whole. Add a rule about names or structure before a pattern for one product's keys. SPFx's own config has nothing that these rules hide without need: look at a real file again after you change them
- **`toJson` goes through the config twice.** The first round finds the objects that must be hidden, because the same object can be in the config earlier, in a place that looks harmless
- **`PWD` and `OLDPWD` are not secrets.** Without that exception, the project's folder is hidden in every path
- **Class instances inside a plugin get only a name.** SPFx's `ManifestPlugin` holds loggers that lead to most of Heft

## Tests

The tests run Microsoft's own webpack task, from `@rushstack/heft-webpack5-plugin`, on a `webpack.config.js` in a temporary folder. That package and `webpack` are development dependencies only. A test config must set `output.path`, or webpack writes to this folder.
