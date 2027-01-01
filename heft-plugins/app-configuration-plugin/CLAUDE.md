# CLAUDE.md

Notes for work on `@andrewconnell/heft-app-configuration-plugin`. The rules for every plugin are in [`PLUGIN.md`](../../.claude/rules/PLUGIN.md), and the options are in [`README.md`](README.md).

## Files

- `src/AppConfigurationPlugin.ts`: the order of the steps, and the connection to Heft
- `src/options.ts`: checks the options, and has the list of clouds. A token goes to `endpoint`
- `src/appConfiguration.ts`: reads the settings, and turns App Configuration's errors into messages

The other files in `src/` that `scripts/shared-code.mts` lists are the same as in the Key Vault plugin. See ADR [0026](../../docs/adrs/0026-plugins-share-code-as-checked-copies.md). Change one here or there, and then run `node scripts/shared-code.mts <plugin folder>` with the plugin that has the change. Everything in the Key Vault plugin's [`CLAUDE.md`](../key-vault-plugin/CLAUDE.md) about the sign-in, messages and tests is true here too, above all: **a test must never run a real `az` or reach a real address.**

## Decisions

- **No `label` means the settings that have no label.** The request then has no `label` parameter, which the REST API defines so. There is no fallback from a label to no label: a build would use a value for another environment without a word
- **A key is shown in messages, because almost every text is a valid key.** Only an entry that cannot be a key or a variable is left out of the message. The README says what to do when a private value was put there
- **References fail.** A Key Vault reference, a feature flag and a snapshot reference are known by their content type. The plugin does not follow a reference: it would send a token to an address that comes from the store
- **Only clouds whose address, audience and sign-in address Microsoft documents.** Bleu has the first two in the documentation and not the third
