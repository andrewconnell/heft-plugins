# @andrewconnell/heft-source-map-upload-plugin

Uploads source maps of production builds to private Azure Storage, and removes them from the SharePoint Framework output.

[Documentation](https://heftplugins.andrewconnell.com/plugins/source-map-upload/) · [Runbook for AI agents](https://heftplugins.andrewconnell.com/plugins/source-map-upload/llms.txt) · [All plugins](https://heftplugins.andrewconnell.com/)

With source maps, an error in a deployed SharePoint Framework (SPFx) web part leads to your TypeScript, and not to minified code. But a map contains your source code, so it must not be deployed with the bundles. This plugin keeps the maps of each production build in a private container in Azure Blob Storage, where your team and Application Insights can use them, and deletes them from the build output. If an upload fails, the build fails and every map stays where it was.

The plugin connects to your storage account and, to sign in, to Microsoft Entra or the place where an Azure machine gives tokens. It takes no keys and collects no data. Microsoft's sign-in library tells Microsoft Entra its name and version, as all Azure libraries do.

## Install

The project must build with Heft, as new projects do from SPFx 1.22 on. A project that builds with gulp cannot use this plugin.

SPFx creates no source maps in production builds. The [source-maps plugin](https://heftplugins.andrewconnell.com/plugins/source-maps/) turns them on, so install both:

```bash
npm install --save-dev @andrewconnell/heft-source-maps-plugin @andrewconnell/heft-source-map-upload-plugin
```

## Configure

You need a storage account and a container with the access level **Private**. The plugin does not create them. Do not use the container that serves your bundles: `heft deploy-azure-storage` creates one that everyone may read.

Add both tasks to `config/heft.json`. A new SPFx project does not have this file, so create it:

```json
{
  "$schema": "https://developer.microsoft.com/json-schemas/heft/v0/heft.schema.json",
  "extends": "@microsoft/spfx-web-build-rig/profiles/default/config/heft.json",
  "phasesByName": {
    "build": {
      "tasksByName": {
        "source-maps": {
          "taskPlugin": {
            "pluginPackage": "@andrewconnell/heft-source-maps-plugin"
          }
        },
        "source-map-upload": {
          "taskDependencies": ["webpack"],
          "taskPlugin": {
            "pluginPackage": "@andrewconnell/heft-source-map-upload-plugin",
            "options": {
              "accountUrl": "https://contoso.blob.core.windows.net",
              "container": "source-maps",
              "pathPrefix": "my-solution"
            }
          }
        }
      }
    }
  }
}
```

If the file exists, add only the tasks that are missing to `phasesByName.build.tasksByName`. `taskDependencies` is required, because the maps must be there first.

Then sign in and build:

```bash
az login
npx heft build --clean --production
```

The output has a line that starts with `[build:source-map-upload] Uploaded to https://contoso.blob.core.windows.net/source-maps/my-solution/:` with the names of the maps, and then `Removed source maps from the output: 1`.

| Build | What the plugin does |
| --- | --- |
| `heft build --production` | Uploads the maps, and then removes them from `dist` and `release` |
| `heft build` | Nothing. The maps of a development build stay |
| `heft start`, `heft build-watch`, also with `--production` | Nothing. The maps stay, because you need them while you work |

The maps are gone before `heft package-solution` creates the `.sppkg` file, and before `heft deploy-azure-storage` uploads `release/assets`. `npm run build` is a production build in a new project, so everyone who runs it uploads maps and must be signed in.

## Options

Options go in `options`, next to `pluginPackage`.

| Option | Type | Default | What it does |
| --- | --- | --- | --- |
| `accountUrl` | `string` | none | Address of the Azure Blob Storage account, without a key or a SAS token. Needs `container` too |
| `container` | `string` | none | Name of a private container that exists. Needs `accountUrl` too |
| `pathPrefix` | `string` | none | Folder in the container, such as `my-solution` or `my-solution/1.2.0`. Without it, the maps go to the top of the container |

An option with the wrong name, type or value fails every build. Without options, the plugin says so in one line, the maps stay, and the build continues. There is no option for a key, a SAS token or a connection string.

### Names, versions and older releases

A map goes to `<container>/<pathPrefix>/<its path in dist>`, such as `source-maps/my-solution/hello-world-web-part_88f7….js.map`.

- **The name links the map to its bundle.** In production builds, SPFx puts a hash in the name of the bundle. The hash changes when the source map does, so each release gets new names, and the maps of older releases stay. To find a map, take the name of the bundle in the error
- **The plugin never replaces or deletes a file in the container.** If the same map is there already, such as after you build the same code twice, that counts as uploaded
- **If another map has the same name, the build fails.** This happens when the project's own webpack files take the hash out of the names, and it can happen when you build the same code with other versions of the build tools. Put the version in `pathPrefix` then

Every production build adds its maps, also those you never release. To delete old ones, use a [lifecycle rule](https://learn.microsoft.com/azure/storage/blobs/lifecycle-management-overview) on the container, and keep them as long as the release is in use.

### All or nothing

The plugin deletes a map only after Azure has confirmed every one of them. Azure checks each file with a checksum. If something fails, all maps stay in `dist`, so **do not publish the whole `dist` folder after a failed build**. Maps that were uploaded before the failure stay in the container. Fix the cause and build again.

### Who can read the maps

Before each upload, the plugin asks Azure for the access level of the container. If everyone may read it, the build fails and nothing is uploaded. If the answer does not come from Azure Storage, such as from a proxy, the build fails too. The plugin cannot see other ways to open a container, such as SAS tokens, a CDN with its own rights, or a role that many people have. It also checks only when it uploads, so do not change the access level later. To rule it out for the whole account, [turn off anonymous access](https://learn.microsoft.com/azure/storage/blobs/anonymous-read-access-prevent).

### Where the bundles point to

A bundle can have a comment with the address of its map. With the two tasks above, there is none, so nobody sees a failed request or learns where your maps are.

| The comment | What the plugin does |
| --- | --- |
| None | Uploads |
| A map next to the bundle, because the project sets webpack's `devtool` to `source-map` | Fails before it uploads, because the map would be gone. Remove the setting |
| An address in your storage account, from `sourceMappingUrl` of the source-maps plugin | Uploads, and warns that everyone who loads the bundles can read the address. Browsers cannot open a private map there |
| The map itself, as `data:`, because the project sets `devtool` to `inline-source-map` or `eval-source-map` | Fails before it uploads, because the map would be published. Remove the setting |
| Another address | Uploads, and warns that the maps are not put there |

### Maps inside a file

A map can also be in the text of a script or style sheet, where nobody can remove it after the build. The plugin searches the scripts and style sheets in `dist` and `release` for these forms:

| Form | Where it comes from |
| --- | --- |
| A `sourceMappingURL=data:` comment | `devtool` set to `inline-source-map`, or `eval-source-map` in each module |
| An object in the code, or JSON in a string, with the source code in `sourcesContent` | `css-loader`, when the project adds its own rule for it. It writes maps when webpack creates source maps. The style sheets that SPFx itself handles do not have them |

If webpack built the file, the build fails before it uploads and names the file. For `css-loader`, set `sourceMap` to `false` in its options:

```js
// config/spfx-customize-webpack.js
module.exports = (config) => {
  config.module.rules.unshift({
    test: /\.pcss$/,
    use: [{ loader: 'css-loader', options: { sourceMap: false } }]
  });
};
```

The build passes with a warning, and **the map is published**, when:

- The map is an object that has only code from `node_modules`
- Webpack did not build the file, such as a script that the project copies or a file of an earlier build
- The comment is in the middle of a line of a script, such as in a string

The plugin does not find a map in another form, such as one that is compressed, or an object without the source code. If the project uses loaders that SPFx does not have, search the bundles once for a comment of your own code.

### Not together with `includeInPackage`

The source-maps plugin can add the maps to the `.sppkg` file, which publishes them to everyone who can load the bundles. This plugin does the opposite, so the build fails when `config/heft.json` has both. It also finds the option in a file that `config/heft.json` extends, and in a rig.

## Sign in

The plugin uses [`DefaultAzureCredential`](https://learn.microsoft.com/azure/developer/javascript/sdk/authentication/credential-chains#defaultazurecredential-overview) of Azure Identity, Microsoft's library. It tries these in order, and takes the first that works:

1. The variables `AZURE_TENANT_ID`, `AZURE_CLIENT_ID` and `AZURE_CLIENT_SECRET` or `AZURE_CLIENT_CERTIFICATE_PATH`
1. A workload identity, and then the managed identity of an Azure machine
1. The sign-in of a developer: the Azure CLI (`az login`), Azure PowerShell, or the Azure Developer CLI

Set the variable `AZURE_TOKEN_CREDENTIALS` to use only one, such as `AzureCliCredential`, which is also faster.

| Who | Role on the container |
| --- | --- |
| The account that builds | **Storage Blob Data Contributor**. Owner or Contributor of the storage account is not enough |
| People who read the maps, also in Application Insights | **Storage Blob Data Reader** |

Give the role on the container, and not on the whole account. A custom role needs three permissions under `Microsoft.Storage/storageAccounts/blobServices`: the action `containers/read` to check the access level, and the data actions `containers/blobs/read` to compare a map that is there already, and `containers/blobs/write` or `containers/blobs/add/action` to upload.

### Which accounts

The plugin sends its token only to an address of this form, and never follows a redirect:

| Cloud | Address |
| --- | --- |
| Azure | `https://<name>.blob.core.windows.net` |
| Azure Government (United States) | `https://<name>.blob.core.usgovcloudapi.net` |
| Azure operated by 21Vianet (China) | `https://<name>.blob.core.chinacloudapi.cn` |

It signs in at Microsoft Entra of the same cloud, and ignores `AZURE_AUTHORITY_HOST`. For the Azure CLI in another cloud, run `az cloud set` before `az login`. A custom domain, a local emulator, and the DNS zone endpoints that Microsoft retires in 2027 do not work.

## Examples

### Use the maps in Application Insights

Application Insights can [show your source code for an error](https://learn.microsoft.com/azure/azure-monitor/app/source-map-support) when you select the container under **Properties** > **Change source map Blob Container**. It looks for the name of the bundle with `.map` at the end.

Microsoft's two pages do not agree on the folder. [One](https://learn.microsoft.com/azure/azure-monitor/app/source-map-support) says that it is the path in the address of the bundle: for `https://cdn.example.com/my-solution/hello.js`, it looks for `my-solution/hello.js.map`, so `pathPrefix` is `my-solution`. [The other](https://learn.microsoft.com/troubleshoot/azure/azure-monitor/app-insights/telemetry/javascript-sdk-troubleshooting#troubleshoot-source-map-support-for-javascript-applications) has an example without the folder. Start with the path of your bundles, which you find in the **Network** panel of the browser. If the portal finds no map, download it from the container, and drag it onto the call stack.

### Build in GitHub Actions, without a stored secret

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

Builds of pull requests should not upload. Run `npx heft build --clean` there, without `--production`.

## Troubleshooting

- **`Nothing to upload. Set the "accountUrl" and "container" options …`** The build passes, and the maps are still in `dist`. Set both options.
- **`Uploaded nothing: …`** This is normal in development builds and in watch mode.
- **`There are no source maps to upload`** Add the source-maps plugin to the `build` phase. If it is there, the project turns the maps off: look for `devtool` in `config/spfx-customize-webpack.js` and the webpack patches.
- **`Webpack did not finish before this task`** Add `"taskDependencies": ["webpack"]` to the task.
- **`This phase has no webpack task`** Move the task to the `build` phase.
- **`The output has source maps that webpack did not write in this build`** An earlier build left them in `dist` or `release`, and they could be deployed. Build with `--clean`.
- **`These files point to a source map next to them`** Remove `devtool` from the project's webpack files. The source-maps plugin needs no such setting. If the project copies a script of somebody else with its map, do not copy the map.
- **`These files contain their source map`** Remove `devtool`, or the webpack plugin that puts the map there, and build with `--clean`. A library can also bring such a comment, when the project turns the minifier off.
- **`These files contain the source map of a module in their code`** Set `sourceMap` to `false` in the options of `css-loader`. If your code imports a map as a file, load it at run time instead. Then build with `--clean`. See [Maps inside a file](#maps-inside-a-file).
- **`These files contain a source map of a library, or one that this plugin cannot place`** The build passes, and everyone who can load the file can read the map. Look at the files that it names. If an earlier build left one, build with `--clean`. See [Maps inside a file](#maps-inside-a-file).
- **`… are different source maps with one name`** Two bundles in different output folders have the same name. Rename one.
- **`… has "includeInPackage" on`** See [above](#not-together-with-includeinpackage).
- **`The bundles have the address of your storage`, `The bundles point to …`** The build passes. See [Where the bundles point to](#where-the-bundles-point-to).
- **`Not signed in to Azure`** Run `az login`. On a build server, sign in before the build. If `AZURE_TOKEN_CREDENTIALS` is set, only the sign-in that it names is used.
- **`Could not sign in to Azure`** There is a sign-in, and it did not work. If the message has a code such as `AADSTS7000215`, look it up in [Microsoft's list](https://learn.microsoft.com/entra/identity-platform/reference-error-codes). Without a code, check the network.
- **`… did not accept the sign-in … The account belongs to the tenant …`** You are signed in to another tenant. Run the command in the message.
- **`… The account that is signed in may not do this`** It needs the role **Storage Blob Data Contributor** on the container. A new role can take some minutes to work.
- **`The network settings of the storage account probably do not let this computer in`** Allow its address, or build in a network that the account allows.
- **`There is no such container`** Create it, or correct `container`.
- **`Could not find out who can read the container`** Something between you and Azure answered, such as a proxy or a sign-in page. Nothing was uploaded.
- **`Everyone on the internet may read the container`** Change its access level to **Private**, or use another container.
- **`… is there already, with another source map`** See [Names, versions and older releases](#names-versions-and-older-releases).
- **`There is no https://… , or this computer cannot find it`** Check `accountUrl` and your network.
- **`The connection to … failed`** Behind a proxy, set `HTTPS_PROXY` and `NODE_USE_ENV_PROXY=1`.
- **`… is busy`, `… dropped the connection`** The plugin waits and tries again, up to three times.
- **`… did not confirm the upload`** Something between you and Azure answered, such as a proxy. The maps stay.
- **`The source maps are uploaded, and these could not be deleted`** Delete the files that the message names before you package or deploy.
- **`The "accountUrl" option is not the address …`, `The "container" option is not the name …`, `The "pathPrefix" option is not a folder …`** The message says what fits. It does not show the value, which can hold a key. If you put a key or a SAS token there, take it out of `config/heft.json` and out of Git, and [replace the key](https://learn.microsoft.com/azure/storage/common/storage-account-keys-manage).

> [!WARNING]
> Azure Identity, the sign-in library, has its own log, which the variable `AZURE_LOG_LEVEL` turns on. With `info` or `verbose`, **that log can contain an access token**, for example when the Azure CLI or Azure PowerShell answers in an unexpected form. Never turn it on in CI, and never share its output. The plugin cannot filter it.

## FAQ

### Does the source map upload plugin upload in development builds or in heft start?

No. `@andrewconnell/heft-source-map-upload-plugin` uploads only in `heft build --production`, and then removes the maps from `dist` and `release`. In `heft build` without `--production`, and in `heft start` and `heft build-watch`, also with `--production`, it does nothing and the maps stay.

### What happens to the source maps when an upload to Azure Storage fails?

The build fails, and every map stays in `dist`. `@andrewconnell/heft-source-map-upload-plugin` deletes a map only after Azure has confirmed every one of them, so do not publish the whole `dist` folder after a failed build.

Maps that were uploaded before the failure stay in the container. Fix the cause and build again.

### Does the source map upload plugin need a storage account key or a SAS token?

No. `@andrewconnell/heft-source-map-upload-plugin` has no option for a key, a SAS token or a connection string. It signs in with [`DefaultAzureCredential`](https://learn.microsoft.com/azure/developer/javascript/sdk/authentication/credential-chains#defaultazurecredential-overview) of Azure Identity, such as with `az login`, and the account that builds needs the role **Storage Blob Data Contributor** on the container.

### Does the source map upload plugin create the storage account or the container?

No. `@andrewconnell/heft-source-map-upload-plugin` needs a storage account and a container with the access level **Private** that exist already. Before each upload it asks Azure for the access level of the container, and if everyone may read it, the build fails and nothing is uploaded.

### Do I need the source-maps plugin to upload source maps of an SPFx project?

Yes. SPFx creates no source maps in production builds, so there is nothing to upload without them. The [source-maps plugin](https://heftplugins.andrewconnell.com/plugins/source-maps/) turns them on, so install it together with `@andrewconnell/heft-source-map-upload-plugin`.

## Supported versions

- SPFx 1.22 to 1.24
- Node.js 22.22.2 or later, and 24.15.0 or later. SPFx 1.22 supports Node.js 22 only
