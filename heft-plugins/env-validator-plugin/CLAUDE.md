# CLAUDE.md

Notes for work on `@andrewconnell/heft-env-validator-plugin`. The rules for every plugin are in [`PLUGIN.md`](../../.claude/rules/PLUGIN.md), and the options are in [`README.md`](README.md).

## Files

- `src/EnvValidatorPlugin.ts`: reads the files, decides which value wins, and connects to Heft
- `src/envSchema.ts`: reads the schema with Ajv, converts values, and writes the messages
- `src/example.ts`: the text of `.env.example`
- `src/schemas/`: the options, which Heft checks before the plugin runs

## Decisions

- **The task has a phase of its own.** See ADR [0009](../../docs/adrs/0009-checks-before-the-build-get-their-own-phase.md)
- **No value gets into a message.** `envSchema.ts` uses Ajv's text only for the keywords in `SAFE_MESSAGES`, where it holds nothing but the schema's own words. Never turn on Ajv's `verbose` or `$data`, print its `params` without a look at what they hold, or pass on an error of `JSON.parse`, which quotes the file
- **Ajv, and not `JsonSchema` of `@rushstack/node-core-library`.** That one returns its problems as one text, so the plugin could not write its own messages
- **The plugin converts types itself.** Ajv's `coerceTypes` accepts `0x1F` and ` 5 `, and its result depends on the order of the rules
- **`example.ts` gets the schema and never the environment,** so it cannot write a value
- **Watch mode compares the text of the files.** Heft's `changed` is not reliable for a file that does not exist, and `.env` often does not. `watchFs.stat` makes Heft watch for it

## Tests

`fakeHeft.spec.util.ts` has `watchFs` here, in place of the template's `watchGlobAsync`.
