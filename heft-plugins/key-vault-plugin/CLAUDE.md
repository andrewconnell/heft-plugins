# CLAUDE.md

Notes for work on `@andrewconnell/heft-key-vault-plugin`. The rules for every plugin are in [`PLUGIN.md`](../../.claude/rules/PLUGIN.md), and the options are in [`README.md`](README.md).

## Files

- `src/KeyVaultPlugin.ts`: the order of the steps, and the connection to Heft
- `src/options.ts`: checks the options, and has the list of clouds. A token goes to `vaultUrl`
- `src/keyVault.ts`: reads the secrets, and turns Key Vault's errors into messages

These three know nothing about Key Vault. The App Configuration plugin has the same files, and the two `*Azure.spec.util.ts` files, as copies that must stay the same: see ADR [0026](../../docs/adrs/0026-plugins-share-code-as-checked-copies.md). After a change, run `node scripts/shared-code.mts key-vault-plugin`:

- `src/signIn.ts`: gets a token from Azure Identity
- `src/azureRequest.ts`: one GET request, with the waits and the errors
- `src/environment.ts`: which variables are still needed, and how they are set

## Decisions

- **Azure Identity signs in, and `fetch` reads the vault.** See ADR [0021](../../docs/adrs/0021-plugins-that-load-from-azure-sign-in-with-azure-identity.md)
- **Nothing that came from outside is printed as it is.** Not the text of an answer, not an error of Azure Identity, `fetch` or `JSON.parse`, and no `cause`, which `--debug` and other tools can print. Messages have a status, an `AADSTS` number, and an id or a tenant that matches a strict pattern. Key Vault's own codes are compared and not printed
- **An option that is wrong is not shown either.** Somebody can have put a secret in it, also in the place of a variable, so a message about `secrets` gives the position of the entry. The schema does not check the values in `secrets`, because Heft would print the name next to a wrong one. Heft does print the name of an unknown option, which is what finds a typing error
- **`AZURE_LOG_LEVEL` can print an access token.** It is the log of Azure Identity, which the plugin cannot filter. Two cases in the test project record it. When one fails after an update of the library, look at what it logs now, and correct the README
- **There is no way to allow another address,** not by an option, a variable or a flag. Tests replace `fetch` in their own process instead
- **No variable is set unless every secret was read,** so that a later round of watch mode cannot keep half of an old result
- **No `runIncremental`.** Heft runs `run` in each round of watch mode, and the plugin does nothing after it has loaded once. Nothing starts a new round when the first one fails, because the plugin watches no files

## Tests

**A test must never run a real `az` or reach a real address.** Computers of developers are often signed in.

- `noRealAzure.spec.util.ts` runs before each test file. It takes `PATH`, the home folder and the `AZURE_` variables away from the real process, stops when a new process still gets them, and refuses every connection
- `fakeAzure.spec.util.ts` adds the fake `az` and a local server, and writes down every other connection that something tries. Azure Identity asks `169.254.169.254` for a managed identity, which is refused too
- `fake/azure.mts` does the same for the test project. It stops when the first `az`, `azd` or `pwsh` on `PATH` is not the fake, and on Windows

Never remove one of these because another one seems to be enough.
