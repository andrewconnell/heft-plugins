# @andrewconnell/heft-key-vault-plugin

Loads secrets from Azure Key Vault into environment variables for a SharePoint Framework build.

[Documentation](https://heftplugins.andrewconnell.com/plugins/key-vault/) · [Runbook for AI agents](https://heftplugins.andrewconnell.com/plugins/key-vault/llms.txt) · [All plugins](https://heftplugins.andrewconnell.com/)

A SharePoint Framework (SPFx) build sometimes needs a secret, such as a token that uploads files, and it then ends up in a `.env` file on every computer. This plugin reads the secrets that you list from Azure Key Vault when the build starts, and sets them as environment variables for that build only. It signs in with the Azure sign-in that you already have. It prints the names of variables and secrets, never a value, and writes nothing to a file.

The plugin connects to your vault and, to sign in, to Microsoft Entra or the place where an Azure machine gives tokens. It collects no data. Microsoft's sign-in library tells Microsoft Entra its name and version, as all Azure libraries do.

> [!CAUTION]
> Use the variables in the build only, never in the code of the solution. Do not give them to the [define plugin](https://heftplugins.andrewconnell.com/plugins/define/) or to webpack's `DefinePlugin`: the values would be plain text in the public bundle, and everyone who can open the page could read them. The define plugin takes every variable whose name starts with `WEBPACK__`, so never load a secret under such a name.

## Install

The project must build with Heft, as new projects do from SPFx 1.22 on. A project that builds with gulp cannot use this plugin.

```bash
npm install --save-dev @andrewconnell/heft-key-vault-plugin
```

## Configure

Add the `check-env` phase to `config/heft.json`, and let `build` depend on it. A new SPFx project does not have this file, so create it:

```json
{
  "$schema": "https://developer.microsoft.com/json-schemas/heft/v0/heft.schema.json",
  "extends": "@microsoft/spfx-web-build-rig/profiles/default/config/heft.json",
  "phasesByName": {
    "check-env": {
      "tasksByName": {
        "key-vault": {
          "taskPlugin": {
            "pluginPackage": "@andrewconnell/heft-key-vault-plugin",
            "options": {
              "vaultUrl": "https://contoso.vault.azure.net",
              "secrets": {
                "UPLOAD_TOKEN": "upload-token"
              }
            }
          }
        }
      }
    },
    "build": {
      "phaseDependencies": ["check-env"]
    }
  }
}
```

If the file exists, add the `key-vault` task to the `check-env` phase, or the whole phase if it is not there, and add `"check-env"` to `phaseDependencies` of the `build` phase. Keep everything else.

Use the address of your own vault, which the Azure portal shows as **Vault URI**. In `secrets`, the name of the variable comes first, and then the name of the secret in the vault.

The task has a phase of its own because Heft runs the tasks of one phase side by side. In the `build` phase, others would start before the variables are there.

Then sign in and build:

```bash
az login
npx heft build --clean
```

The output has the line `[check-env:key-vault] Loaded from https://contoso.vault.azure.net: UPLOAD_TOKEN`. Every later task of the same command can now read `process.env.UPLOAD_TOKEN`, and so can `config/spfx-customize-webpack.js`.

### With the env-validator plugin

The [env-validator plugin](https://heftplugins.andrewconnell.com/plugins/env-validator/) can check the variables that come from the vault. Put both tasks in `check-env`, and let `env-validator` wait for `key-vault`:

```json
"check-env": {
  "tasksByName": {
    "key-vault": {
      "taskPlugin": {
        "pluginPackage": "@andrewconnell/heft-key-vault-plugin",
        "options": {
          "vaultUrl": "https://contoso.vault.azure.net",
          "secrets": {
            "UPLOAD_TOKEN": "upload-token"
          }
        }
      }
    },
    "env-validator": {
      "taskDependencies": ["key-vault"],
      "taskPlugin": {
        "pluginPackage": "@andrewconnell/heft-env-validator-plugin"
      }
    }
  }
}
```

Without `taskDependencies`, the check starts at the same time, and says that the variables are missing.

## Options

Options go in `options`, next to `pluginPackage`.

| Option | Type | Default | What it does |
| --- | --- | --- | --- |
| `vaultUrl` | `string` | none | Address of the vault, without the name of a secret. Needs `secrets` too |
| `secrets` | `object` | none | The variables to set, as `{ "name of the variable": "name of the secret" }`. Needs `vaultUrl` too |
| `overwrite` | `boolean` | `false` | Whether a secret replaces a variable that already has a value |

An option with the wrong name, type or value fails the build. Without `vaultUrl` and `secrets`, the plugin says so in one line, and the build continues. There is no option for a key or a password.

### When a variable is already set

| The variable | `"overwrite": false` | `"overwrite": true` |
| --- | --- | --- |
| Is not set | Gets the secret | Gets the secret |
| Is set, but empty | Gets the secret | Gets the secret |
| Has a value | Keeps it. The plugin does not ask the vault for this secret | Gets the secret |

- **Empty counts as not set,** as in the env-validator plugin. On a build server, a variable is often empty because something that should fill it did not
- **When every variable has a value, nobody has to sign in.** The plugin then makes no connection. Someone without access to the vault can set the variables by hand
- **The plugin does not read `.env`.** A variable that is only in that file counts as not set

### What it loads

- The newest version of each secret
- All or nothing: when one secret fails, no variable is set, and the build stops before anything is compiled. The output names each secret that failed. A failure of the whole vault, such as a sign-in that it does not accept, ends the loading: the output then has that failure and those before it, and the other secrets were not tried
- A secret that is empty fails the build

### When it runs

It runs in `heft build`, `heft test` and `heft start`, for development and production. It loads the secrets once. **While `heft start` runs, it does not notice a secret that changed in the vault: start it again.**

The variables exist only in the command that loaded them. An SPFx project's `npm run build` is two commands, `heft test` and `heft package-solution`, and the second one does not have them. They are not set in your terminal either.

### Who can see the values

The plugin does not print or write them, but every later task, script and package that runs in the same build can read them, as with any environment variable. A build server hides only the secrets that it knows, and it does not know these: if another tool prints one, it is in the log. Load only what the build needs.

## Sign in

The plugin uses [`DefaultAzureCredential`](https://learn.microsoft.com/azure/developer/javascript/sdk/authentication/credential-chains#defaultazurecredential-overview) of Azure Identity, Microsoft's library. It tries these in order, and takes the first that works:

1. The variables `AZURE_TENANT_ID`, `AZURE_CLIENT_ID` and `AZURE_CLIENT_SECRET` or `AZURE_CLIENT_CERTIFICATE_PATH`
1. A workload identity, and then the managed identity of an Azure machine
1. The sign-in of a developer: the Azure CLI (`az login`), Azure PowerShell, or the Azure Developer CLI

Set the variable `AZURE_TOKEN_CREDENTIALS` to use only one, such as `AzureCliCredential`, which is also faster.

The account needs the role **Key Vault Secrets User** on the vault. If the vault uses access policies, it needs the secret permission **Get**. The plugin never lists or changes secrets.

### Which vaults

The plugin sends its token only to an address of this form, and never follows a redirect:

| Cloud | Address |
| --- | --- |
| Azure | `https://<name>.vault.azure.net` |
| Azure Government (United States) | `https://<name>.vault.usgovcloudapi.net` |
| Azure operated by 21Vianet (China) | `https://<name>.vault.azure.cn` |

It signs in at Microsoft Entra of the same cloud, and ignores `AZURE_AUTHORITY_HOST`. For the Azure CLI in another cloud, run `az cloud set` before `az login`. Managed HSM has no secrets, so it does not work.

## Examples

Load two secrets, and let the vault win over what is set. In `config/heft.json`:

```json
"options": {
  "vaultUrl": "https://contoso.vault.azure.net",
  "secrets": {
    "UPLOAD_TOKEN": "upload-token",
    "FEED_PASSWORD": "feed-password"
  },
  "overwrite": true
}
```

Build in GitHub Actions, without a stored secret:

```yaml
jobs:
  build:
    runs-on: ubuntu-latest
    permissions:
      contents: read
      id-token: write
    steps:
      # check out the code and set up Node.js first
      - run: npm ci # before the sign-in, so that install scripts cannot use it
      - uses: azure/login@v3
        with:
          client-id: ${{ vars.AZURE_CLIENT_ID }}
          tenant-id: ${{ vars.AZURE_TENANT_ID }}
          subscription-id: ${{ vars.AZURE_SUBSCRIPTION_ID }}
      - run: npm run build
        env:
          AZURE_TOKEN_CREDENTIALS: AzureCliCredential
```

Do not run this for pull requests from people you do not trust. Their code runs in the build, and can read the secrets.

To use two vaults, add a second task with another name in `check-env`. Let `env-validator` wait for both.

## Troubleshooting

- **`Nothing to load. Set the "vaultUrl" and "secrets" options …`** The build passes. Set both options.
- **`Not signed in to Azure`** Run `az login`. On a build server, sign in before the build. If `AZURE_TOKEN_CREDENTIALS` is set, only the sign-in that it names is used.
- **`Could not sign in to Azure`** There is a sign-in, and it did not work. If the message has a code such as `AADSTS7000215`, look it up in [Microsoft's list](https://learn.microsoft.com/entra/identity-platform/reference-error-codes). Without a code, check the network.
- **`… did not accept the sign-in … The vault belongs to the tenant …`** You are signed in to another tenant. Run the command in the message.
- **`… The account that is signed in may not read it`** The account needs the role **Key Vault Secrets User**, or the permission **Get**. Owner or Contributor of the vault is not enough. A new role can take some minutes to work.
- **`… does not have the secret …`** Check the name in `secrets`. It is the name in the vault, not the name of the variable. If the message shows a secret itself, because it was put in `secrets` by mistake, take it out of `config/heft.json` and out of Git, and replace the secret: it is now in the output, and it was sent to the vault in an address.
- **`The secret is disabled`** Enable it in the vault.
- **`The firewall of the vault does not let this computer in`, `The vault allows only private connections`** Change the network settings of the vault, or build in a network that it allows.
- **`There is no https://… , or this computer cannot find it`** Check `vaultUrl` and your network.
- **`The connection to … failed`** Behind a proxy, set `HTTPS_PROXY` and `NODE_USE_ENV_PROXY=1`.
- **`… is busy`, `… dropped the connection`** The plugin waits and tries again, up to three times.
- **`The "vaultUrl" option is not the address of an Azure Key Vault`** Use the address of the vault itself, as in the table above.
- **`In entry … of the "secrets" option, …`** The message gives the position, and not the text, because the text can be a secret. The name of the variable comes first. Then the name of the secret, not its address, version or value. If you put the secret itself there, take it out of `config/heft.json` and out of Git, and replace the secret.
- **The variable is not there in a task:** the task starts before `check-env` ends, or runs in another command. Compare `config/heft.json` with the snippet above.
- **`heft start` stays stopped after a failure:** fix the cause, and start it again.

> [!WARNING]
> Azure Identity, the sign-in library, has its own log, which the variable `AZURE_LOG_LEVEL` turns on. With `info` or `verbose`, **that log can contain an access token**, for example when Azure PowerShell or the Azure CLI answers in an unexpected form. Never turn it on in CI, and never share its output. The plugin cannot filter it. The secrets from the vault do not pass through that library.

## FAQ

### How does the Key Vault plugin sign in to Azure?

`@andrewconnell/heft-key-vault-plugin` uses `DefaultAzureCredential` of Azure Identity, Microsoft's library, so it signs in with the Azure sign-in that you already have, such as `az login`. There is no option for a key or a password.

The account needs the role **Key Vault Secrets User** on the vault, or the secret permission **Get** if the vault uses access policies.

### Does the Key Vault plugin write secrets to a file or to the build output?

No. `@andrewconnell/heft-key-vault-plugin` prints the names of variables and secrets, never a value, and writes nothing to a file. It sets the secrets as environment variables for that build only.

Every later task, script and package that runs in the same build can read the variables, as with any environment variable. Load only what the build needs.

### Can I use a secret from Azure Key Vault in the code of an SPFx web part?

No. Use the variables that `@andrewconnell/heft-key-vault-plugin` sets in the build only, never in the code of the solution. If they go to webpack's `DefinePlugin`, the values are plain text in the public bundle, and everyone who can open the page can read them.

### Does everyone who builds the project need access to the vault?

No. `@andrewconnell/heft-key-vault-plugin` does not ask the vault for a secret when its variable already has a value. When every variable has a value, nobody has to sign in, and the plugin makes no connection, so someone without access to the vault can set the variables by hand.

### Which network connections does the Key Vault plugin make?

`@andrewconnell/heft-key-vault-plugin` connects to your vault and, to sign in, to Microsoft Entra or the place where an Azure machine gives tokens. It collects no data.

The plugin sends its token only to the address of a vault in Azure, Azure Government or Azure operated by 21Vianet, and never follows a redirect.

## Supported versions

- SPFx 1.22 to 1.24
- Node.js 22.22.2 or later, and 24.15.0 or later. SPFx 1.22 supports Node.js 22 only
