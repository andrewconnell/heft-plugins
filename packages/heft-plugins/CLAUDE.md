# CLAUDE.md

Notes for work on `@andrewconnell/heft-plugins`, the setup command. The rules for every package are in [`PLUGIN.md`](../../.claude/rules/PLUGIN.md). This one is not a Heft plugin, so it has no `heft-plugin.json` and no options schema.

## Files

- `src/cli.ts`: the bin. It only connects `run` to the terminal and to npm
- `src/run.ts`: the command line, the checks, the question, and the order of the changes
- `src/heftJson.ts`: works out the new `config/heft.json`, and writes into the text without moving anything
- `src/diff.ts`: the lines that change, as the command shows them
- `src/catalog.ts`, `src/catalog.json`: the plugins that the command knows

## Decisions

- **`src/catalog.json` is generated. Never edit it.** `node scripts/setup-catalog.mts` writes it from the first JSON block under "Configure" in each plugin's README, and `scripts/setup-catalog.test.mts` fails a pull request when the two differ. See ADR [0030](../../docs/adrs/0030-the-setup-command-takes-each-plugins-config-from-its-readme.md)
- **A plugin is added without options.** The READMEs show example values, such as a made-up address, and a plugin with no options never breaks a build (`PLUGIN.md`)
- **The command only adds.** It never changes or removes a value, and it stops when a task with the needed name loads something else
- **A file that loads the plugin anywhere is complete.** The person may have moved it to another task or phase, and a second entry would run it twice
- **`jsonc-parser` reads the file, and this package writes into it.** The parser's own `modify` formats the entry before the new one, and puts that entry's comment after the new one
- **Read everything, then ask, then install, then write.** A problem in `config/heft.json` stops the command before npm runs, and a failed install leaves the file alone
- **npm only.** A package that `package.json` already lists is not installed, which is how pnpm and yarn projects use the command. Another package manager would be a new behavior: see the issue first
- **No `jest` global.** `npm test` runs Jest in ESM mode, as in the plugins, so `run.spec.ts` has fakes written by hand for npm and for the person's answer

## Tests

The unit tests run the command on real files in a temporary folder, and add every plugin of the catalog to one file. The [test project](../../test-projects/heft-plugins/) runs the bin in a real SPFx project through Heft's `run-script-plugin`, because a case of `cases.json` is always a Heft command: it installs two plugins from npm, builds the project with them, and runs the command on a file that it cannot read.
