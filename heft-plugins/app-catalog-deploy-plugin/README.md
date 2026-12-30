# @andrewconnell/heft-app-catalog-deploy-plugin

Uploads the .sppkg to a SharePoint tenant or site app catalog and deploys it, only when you run the build with --deploy.

[Documentation](https://heftplugins.andrewconnell.com/plugins/app-catalog-deploy/) · [Runbook for AI agents](https://heftplugins.andrewconnell.com/plugins/app-catalog-deploy/llms.txt) · [All plugins](https://heftplugins.andrewconnell.com/)

A SharePoint Framework (SPFx) build ends with a `.sppkg` file that somebody must upload and deploy by hand. This plugin does both at the end of the build that made the package. Without `--deploy` it does nothing: it asks for no sign-in and makes no network call. With `--deploy` it changes a live tenant. It collects no data.

## Install

The project must build with Heft, as new projects do from SPFx 1.22 on. A project that builds with gulp cannot use this plugin.

```bash
npm install --save-dev @andrewconnell/heft-app-catalog-deploy-plugin
```

The plugin has no sign-in of its own. It uses that of the [CLI for Microsoft 365](https://pnp.github.io/cli-microsoft365/), so install that too, on each computer that deploys:

```bash
npm install --global @pnp/cli-microsoft365
```

The CLI signs in with a Microsoft Entra app of your own. `m365 setup` helps you create one. See [Sign in](#sign-in) for the permissions.

## Configure

Add the task to `config/heft.json`. A new SPFx project does not have this file, so create it:

```json
{
  "$schema": "https://developer.microsoft.com/json-schemas/heft/v0/heft.schema.json",
  "extends": "@microsoft/spfx-web-build-rig/profiles/default/config/heft.json",
  "phasesByName": {
    "package-solution": {
      "tasksByName": {
        "app-catalog-deploy": {
          "taskDependencies": ["package-solution"],
          "taskPlugin": {
            "pluginPackage": "@andrewconnell/heft-app-catalog-deploy-plugin",
            "options": {
              "siteUrl": "https://contoso.sharepoint.com/sites/appcatalog"
            }
          }
        }
      }
    }
  }
}
```

If the file exists, add only the `app-catalog-deploy` task to `phasesByName.package-solution.tasksByName`. Keep `taskDependencies`: it makes the task wait until SPFx has made the package.

Then run `npm run build`. The output has the line `[package-solution:app-catalog-deploy] Nothing deployed. Add --deploy to deploy to the tenant app catalog at …`.

## Deploy

```bash
m365 login
npm run build -- --deploy
```

npm adds `--deploy` to the last command of the `build` script, which is `heft package-solution --production` in an SPFx project. If your script ends with another command, run Heft yourself:

```bash
npx heft test --clean --production
npx heft package-solution --production --deploy
```

Run both. SPFx packs what the last build left behind, and the plugin cannot see whether that was a development build.

The plugin then does this, and stops at the first step that fails:

1. Checks the options, and that this build made the package
1. Asks the CLI for Microsoft 365 for a token for your tenant
1. Checks that the site has the app catalog that `scope` names
1. Uploads the package. It replaces a package with the same file name
1. Deploys it

The last line is `Deployed my-app.sppkg to the tenant app catalog at …`.

| Build | Without `--deploy` | With `--deploy` |
| --- | --- | --- |
| Production | Does nothing | Deploys |
| Development | Does nothing | Fails before it signs in. A development package loads its code from your computer, so it does not work for other people |
| Watch mode | Does nothing | Fails before it signs in, because it would deploy again after each change. `heft start` does not know the flag |

Approve API permissions that the package asks for in the SharePoint admin center. The plugin does not do that. Adding the app to a site, or updating it there, is also a separate step.

## Options

Options go in `options`, next to `pluginPackage`.

| Option | Type | Default | What it does |
| --- | --- | --- | --- |
| `siteUrl` | `string` | none | Address of the site that has the app catalog, without a page or a library. Without it, the plugin cannot deploy |
| `scope` | `"tenant"` or `"site"` | `"tenant"` | Which app catalog `siteUrl` has |
| `skipFeatureDeployment` | `boolean` | `false` | Makes the solution available without adding it to a site first. The package must allow it, with `skipFeatureDeployment` in `config/package-solution.json` |

An option with the wrong name, type or value fails every build, also without `--deploy`.

### Which app catalog

| Question | `"scope": "tenant"` | `"scope": "site"` |
| --- | --- | --- |
| `siteUrl` | The site of the tenant app catalog, often `/sites/appcatalog` | The site collection that has its own app catalog |
| Who can use the solution | Every site in the tenant | Only that site collection |
| With `skipFeatureDeployment` | It is available in every site at once | It is available in that site collection at once |

The plugin does not look for a catalog by itself, so that `config/heft.json` always says where a deploy goes. It asks SharePoint for the address of the tenant app catalog and compares. A `siteUrl` of another site with the default `scope` fails, and never reaches the tenant app catalog by mistake.

`m365 spo tenant appcatalogurl get` prints the address of the tenant app catalog.

### Sign in

The plugin runs `m365 util accesstoken get` and uses the token for this one deploy. It keeps the token in memory only, and never prints it, what the CLI wrote, or the text of an answer from SharePoint.

- **The Entra app that the CLI signs in with** needs the SharePoint permission `AllSites.FullControl` (delegated) when a person signs in, or `Sites.FullControl.All` (application) on a build server
- **The person** must be able to manage the app catalog
- **The tenant** must be the one in `siteUrl`. `m365 status` shows who is signed in

## Examples

Deploy to the app catalog of one site, and make the solution available there at once. In `config/heft.json`:

```json
"options": {
  "siteUrl": "https://contoso.sharepoint.com/sites/marketing",
  "scope": "site",
  "skipFeatureDeployment": true
}
```

Deploy from GitHub Actions, without a stored secret. The Entra app has a federated credential for the repository:

```yaml
permissions:
  contents: read
  id-token: write
concurrency: deploy-spfx
steps:
  # check out the code and set up Node.js first
  - run: npm ci
  - run: npm install --global @pnp/cli-microsoft365
  - run: m365 login --authType federatedIdentity --appId "$APP_ID" --tenant "$TENANT_ID"
  - run: npm run build -- --deploy
```

Elsewhere, `m365 login --authType certificate` works too. SharePoint does not accept an app that signs in with a client secret. SharePoint does not support two deploys at the same time, so let only one job run.

## Troubleshooting

A message that ends with `Nothing was uploaded` changed nothing in the tenant.

- **`Not signed in: there is no "m365" command`** Install the CLI for Microsoft 365. When it is a development dependency of the project, start the build with `npm run` or `npx`.
- **`Not signed in: "m365" gave no token …`** Run `m365 login`, for the tenant in `siteUrl`. If the message has a code such as `AADSTS500011`, look it up in [Microsoft's list](https://learn.microsoft.com/entra/identity-platform/reference-error-codes).
- **`SharePoint did not accept the sign-in`** Sign in again. On a build server, check that the app signs in with a certificate or a federated identity.
- **`You have no rights to the app catalog …`** See [Sign in](#sign-in).
- **`There is no tenant app catalog …`, `There is no app catalog at …`** A SharePoint administrator must create the catalog, or turn it on for the site. Or `siteUrl` is wrong.
- **`The site … does not have the tenant app catalog`** Correct `siteUrl`, or set `scope` to `"site"`.
- **`The "siteUrl" option is not the address of a SharePoint Online site`** Use the address of the site itself. Pages, libraries, the admin center and SharePoint Server do not work.
- **`There is no package at …`, `… is from an earlier build`** The task runs without SPFx's `package-solution` task before it. Compare `config/heft.json` with the snippet above, and do not use `--no-spppkg`.
- **`--deploy needs --production`** Run `npm run build -- --deploy`, or add `--production`.
- **`SharePoint is limiting requests`** The plugin waited as long as SharePoint asked, up to three times and two minutes each. Wait, and deploy again.
- **`Could not upload …`** The package is not deployed. If the connection broke, the file can be in the app catalog.
- **`Uploaded …, but could not deploy it`** The new package is in the app catalog and is not deployed. Deploy again, or open the app catalog and deploy or delete it there.
- **`The connection to … failed`** Behind a proxy, set `NODE_USE_ENV_PROXY=1` and `HTTPS_PROXY`.
- **`Unrecognized arguments: --deploy`** Only `heft package-solution` knows the flag.

A code and a request id in a message are SharePoint's. Give them to Microsoft support, or search for them.

## Supported versions

- SPFx 1.22 to 1.24
- Node.js 22.22.2 or later, and 24.15.0 or later. SPFx 1.22 supports Node.js 22 only
- SharePoint Online. SharePoint Server is not supported
