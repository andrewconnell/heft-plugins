# @andrewconnell/heft-app-configuration-plugin

Loads settings from Azure App Configuration into environment variables for a SharePoint Framework build.

[Documentation](https://heftplugins.andrewconnell.com/plugins/app-configuration/) · [Runbook for AI agents](https://heftplugins.andrewconnell.com/plugins/app-configuration/llms.txt) · [All plugins](https://heftplugins.andrewconnell.com/)

A SharePoint Framework (SPFx) build often needs settings that differ for test and production, such as the address of an API, and every computer then has its own copy in a `.env` file. This plugin reads the settings that you list from Azure App Configuration when the build starts, and sets them as environment variables for that build only. It signs in with the Azure sign-in that you already have. It prints the names of variables, settings and the label, never a value, and writes nothing to a file.

The plugin connects to your store and, to sign in, to Microsoft Entra or the place where an Azure machine gives tokens. It collects no data. Microsoft's sign-in library tells Microsoft Entra its name and version, as all Azure libraries do.

> [!CAUTION]
> What you put in the code of the solution is public. The [define plugin](https://heftplugins.andrewconnell.com/plugins/define/) and webpack's `DefinePlugin` write values as plain text in the bundle, and everyone who can open the page can read them. The define plugin takes every variable whose name starts with `WEBPACK__`. Do this only with settings that everyone may know. For secrets, use the [Key Vault plugin](https://heftplugins.andrewconnell.com/plugins/key-vault/), and keep them out of the bundle.

## Install

The project must build with Heft, as new projects do from SPFx 1.22 on. A project that builds with gulp cannot use this plugin.

```bash
npm install --save-dev @andrewconnell/heft-app-configuration-plugin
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
        "app-configuration": {
          "taskPlugin": {
            "pluginPackage": "@andrewconnell/heft-app-configuration-plugin",
            "options": {
              "endpoint": "https://contoso.azconfig.io",
              "settings": {
                "API_URL": "Api:Url"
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

If the file exists, add the `app-configuration` task to the `check-env` phase, or the whole phase if it is not there, and add `"check-env"` to `phaseDependencies` of the `build` phase. Keep everything else.

Use the address of your own store, which the Azure portal shows as **Endpoint**. In `settings`, the name of the variable comes first, and then the key of the setting in the store.

The task has a phase of its own because Heft runs the tasks of one phase side by side. In the `build` phase, others would start before the variables are there.

Then sign in and build:

```bash
az login
npx heft build --clean
```

The output has the line `[check-env:app-configuration] Loaded from https://contoso.azconfig.io: API_URL`. Every later task of the same command can now read `process.env.API_URL`, and so can `config/spfx-customize-webpack.js`.

### With the Key Vault and env-validator plugins

All three go in `check-env`. The [Key Vault plugin](https://heftplugins.andrewconnell.com/plugins/key-vault/) and this one can load side by side. The [env-validator plugin](https://heftplugins.andrewconnell.com/plugins/env-validator/) checks what they loaded, so it waits for both:

```json
"check-env": {
  "tasksByName": {
    "app-configuration": {
      "taskPlugin": {
        "pluginPackage": "@andrewconnell/heft-app-configuration-plugin",
        "options": {
          "endpoint": "https://contoso.azconfig.io",
          "settings": {
            "API_URL": "Api:Url"
          }
        }
      }
    },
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
      "taskDependencies": ["app-configuration", "key-vault"],
      "taskPlugin": {
        "pluginPackage": "@andrewconnell/heft-env-validator-plugin"
      }
    }
  }
}
```

List in `taskDependencies` only the tasks that you have. Without it, the check starts at the same time as the loading, and says that the variables are missing.

Do not load the same variable with both plugins: which value it gets is then a matter of chance.

## Options

Options go in `options`, next to `pluginPackage`.

| Option | Type | Default | What it does |
| --- | --- | --- | --- |
| `endpoint` | `string` | none | Address of the store, and never a connection string. Needs `settings` too |
| `settings` | `object` | none | The variables to set, as `{ "name of the variable": "key of the setting" }`. Needs `endpoint` too |
| `label` | `string` | none | The label of every setting in `settings`. Without it, the plugin reads the settings that have no label |
| `overwrite` | `boolean` | `false` | Whether a setting replaces a variable that already has a value |

An option with the wrong name, type or value fails the build. Without `endpoint` and `settings`, the plugin says so in one line, and the build continues. There is no option for a key or a connection string.

### Labels

In App Configuration, the same key with another label is another setting. The plugin looks for exactly one:

- **Without `label`,** it reads the setting that has no label, which the Azure portal shows as **(No label)**. A setting that has a label is then not found
- **With `label`,** it reads the setting with that label. When there is none, it does not fall back to the setting without a label. `*` does not mean "any label"

One task has one label. For settings with different labels, add a second task with another name in `check-env`.

### When a variable is already set

| The variable | `"overwrite": false` | `"overwrite": true` |
| --- | --- | --- |
| Is not set | Gets the setting | Gets the setting |
| Is set, but empty | Gets the setting | Gets the setting |
| Has a value | Keeps it. The plugin does not ask the store for this setting | Gets the setting |

- **Empty counts as not set,** as in the env-validator plugin. On a build server, a variable is often empty because something that should fill it did not
- **When every variable has a value, nobody has to sign in.** The plugin then makes no connection. Someone without access to the store can set the variables by hand
- **The plugin does not read `.env`.** A variable that is only in that file counts as not set

### What it loads

- The text of the setting as it is in the store. JSON stays JSON text: with the content type `application/json`, the value `"on"` keeps its quotation marks
- All or nothing: when one setting fails, no variable is set, and the build stops before anything is compiled. The output names each setting that failed. A failure of the whole store, such as a sign-in that it does not accept, ends the loading: the output then has that failure and those before it, and the other settings were not tried
- A setting that is empty fails the build
- **A reference to Key Vault, a feature flag or a reference to a snapshot fails the build,** because its value is not the value that you want. Load the secret of a Key Vault reference with the [Key Vault plugin](https://heftplugins.andrewconnell.com/plugins/key-vault/)

### When it runs

It runs in `heft build`, `heft test` and `heft start`, for development and production. It loads the settings once. **While `heft start` runs, it does not notice a setting that changed in the store: start it again.**

The variables exist only in the command that loaded them. An SPFx project's `npm run build` is two commands, `heft test` and `heft package-solution`, and the second one does not have them. They are not set in your terminal either.

### Who can see the values

The plugin does not print or write them, but every later task, script and package that runs in the same build can read them, as with any environment variable. If another tool prints one, it is in the log. Load only what the build needs.

## Sign in

The plugin uses [`DefaultAzureCredential`](https://learn.microsoft.com/azure/developer/javascript/sdk/authentication/credential-chains#defaultazurecredential-overview) of Azure Identity, Microsoft's library. It tries these in order, and takes the first that works:

1. The variables `AZURE_TENANT_ID`, `AZURE_CLIENT_ID` and `AZURE_CLIENT_SECRET` or `AZURE_CLIENT_CERTIFICATE_PATH`
1. A workload identity, and then the managed identity of an Azure machine
1. The sign-in of a developer: the Azure CLI (`az login`), Azure PowerShell, or the Azure Developer CLI

Set the variable `AZURE_TOKEN_CREDENTIALS` to use only one, such as `AzureCliCredential`, which is also faster.

The account needs the role **App Configuration Data Reader** on the store. The plugin never lists or changes settings.

### Which stores

The plugin sends its token only to an address of this form, and never follows a redirect. The name can be that of a replica:

| Cloud | Address |
| --- | --- |
| Azure | `https://<name>.azconfig.io` |
| Azure Government (United States) | `https://<name>.azconfig.azure.us` |
| Azure operated by 21Vianet (China) | `https://<name>.azconfig.azure.cn` |

It signs in at Microsoft Entra of the same cloud, and ignores `AZURE_AUTHORITY_HOST`. For the Azure CLI in another cloud, run `az cloud set` before `az login`. Other clouds, such as Bleu, do not work.

## Examples

Load two settings for production, and let the store win over what is set. In `config/heft.json`:

```json
"options": {
  "endpoint": "https://contoso.azconfig.io",
  "settings": {
    "API_URL": "Web/Api:Url",
    "CDN_PATH": "Web/Cdn:Path"
  },
  "label": "production",
  "overwrite": true
}
```

Write a key as the Azure portal shows it, also when it has `/`, `:` or a space. The plugin encodes it.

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

Do not run this for pull requests from people you do not trust. Their code runs in the build, and can read the settings.

## Troubleshooting

- **`Nothing to load. Set the "endpoint" and "settings" options …`** The build passes. Set both options.
- **`Not signed in to Azure`** Run `az login`. On a build server, sign in before the build. If `AZURE_TOKEN_CREDENTIALS` is set, only the sign-in that it names is used.
- **`Could not sign in to Azure`** There is a sign-in, and it did not work. If the message has a code such as `AADSTS7000215`, look it up in [Microsoft's list](https://learn.microsoft.com/entra/identity-platform/reference-error-codes). Without a code, check the network.
- **`… did not accept the sign-in`** You are probably signed in to another tenant than that of the store's subscription. Run `az login --tenant <tenant>` with the right one.
- **`… The account that is signed in may not read it`** The account needs the role **App Configuration Data Reader**. Owner or Contributor of the store is not enough. A new role can take up to 15 minutes to work.
- **`… does not have the setting …`** The message has the key and the label that the plugin looked for, or `no label`. Check both in the store: see [Labels](#labels). If the message shows a private value, because it was put in `settings` by mistake, take it out of `config/heft.json` and out of Git, and replace it: it is now in the output, and it was sent to the store in an address.
- **`… is a reference to a secret in Azure Key Vault`** Load that secret with the [Key Vault plugin](https://heftplugins.andrewconnell.com/plugins/key-vault/), and take the setting out of `settings`.
- **`… is a feature flag`, `… is a reference to a snapshot`** Take it out of `settings`.
- **`The store does not allow public network access`, `The network security perimeter of the store …`** Change the network settings of the store, or build in a network that it allows.
- **`There is no https://… , or this computer cannot find it`** Check `endpoint` and your network.
- **`The connection to … failed`** Behind a proxy, set `HTTPS_PROXY` and `NODE_USE_ENV_PROXY=1`.
- **`… is busy`, `… dropped the connection`** The plugin waits and tries again, up to three times. If it then fails with `HTTP 429`, the store has used up its requests: the free tier has a small number for each day.
- **`The "endpoint" option is a connection string`** A connection string holds a key. Use the address only. If the connection string was in Git or in the output of another tool, make a new key for the store.
- **`The "endpoint" option is not the address of an Azure App Configuration store`** Use the address of the store itself, as in the table above.
- **`In entry … of the "settings" option, …`** The message gives the position, and not the text, because the text can be private. The name of the variable comes first, then the key of the setting, not its value.
- **`The "label" option cannot be the label of a setting, …`** To read settings without a label, remove the option. If a connection string was there, make a new key for the store.
- **The variable is not there in a task:** the task starts before `check-env` ends, or runs in another command. Compare `config/heft.json` with the snippet above.
- **`heft start` stays stopped after a failure:** fix the cause, and start it again.

> [!WARNING]
> Azure Identity, the sign-in library, has its own log, which the variable `AZURE_LOG_LEVEL` turns on. With `info` or `verbose`, **that log can contain an access token**, for example when Azure PowerShell or the Azure CLI answers in an unexpected form. Never turn it on in CI, and never share its output. The plugin cannot filter it. The settings from the store do not pass through that library.

## FAQ

### Does the App Configuration plugin write the settings to a `.env` file?

No. `@andrewconnell/heft-app-configuration-plugin` reads the settings that you list from Azure App Configuration when the build starts, and sets them as environment variables for that build only. It writes nothing to a file, and it prints the names of variables, settings and the label, never a value.

The plugin does not read `.env` either. A variable that is only in that file counts as not set.

### Does the App Configuration plugin need a connection string or an access key?

No. `@andrewconnell/heft-app-configuration-plugin` has no option for a key or a connection string. It signs in with [`DefaultAzureCredential`](https://learn.microsoft.com/azure/developer/javascript/sdk/authentication/credential-chains#defaultazurecredential-overview) of Azure Identity, which uses the Azure sign-in that you already have, such as `az login`.

The account needs the role **App Configuration Data Reader** on the store. The plugin never lists or changes settings.

### Can the App Configuration plugin load secrets or Key Vault references?

No. In `@andrewconnell/heft-app-configuration-plugin`, a setting that is a reference to Key Vault fails the build, and so do a feature flag and a reference to a snapshot. Load the secret of a Key Vault reference with the [Key Vault plugin](https://heftplugins.andrewconnell.com/plugins/key-vault/).

What you put in the code of the solution is public, so put only settings that everyone may know in the bundle.

### Does `heft start` pick up a setting that changes in Azure App Configuration?

No. `@andrewconnell/heft-app-configuration-plugin` runs in `heft build`, `heft test` and `heft start`, for development and production, and loads the settings once. While `heft start` runs, it does not notice a setting that changed in the store, so start it again.

### Can someone without access to the Azure App Configuration store still build the project?

Yes, with the default `"overwrite": false`. A variable that already has a value keeps it, and `@andrewconnell/heft-app-configuration-plugin` does not ask the store for that setting. When every variable has a value, nobody has to sign in and the plugin makes no connection, so someone without access to the store can set the variables by hand.

## Supported versions

- SPFx 1.22 to 1.24
- Node.js 22.22.2 or later, and 24.15.0 or later. SPFx 1.22 supports Node.js 22 only
