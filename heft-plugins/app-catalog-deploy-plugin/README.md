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

Then run `npm run build`. The output has the line `[package-solution:app-catalog-deploy] Nothing deployed. To deploy to the tenant app catalog at …, run: npm run build -- --deploy`.

## Deploy

```bash
m365 login
npm run build -- --deploy
```

The `--` between `build` and `--deploy` is needed: without it, npm keeps the flag to itself and nothing is deployed. npm adds `--deploy` to the last command of the `build` script, which is `heft package-solution --production` in an SPFx project. If your script ends with another command, run Heft yourself:

```bash
npx heft test --clean --production
npx heft package-solution --production --deploy
```

Always run both. The second command packs what the last build left in `release`, and `--production` there does not turn a development build into a production build. The plugin refuses a package when a bundle has no hash in its name and has webpack's development comments, which is what SPFx 1.22 and 1.24 write. It cannot recognize a development build that the project changed to look different.

The plugin then does this, and stops at the first step that fails:

1. Checks the options, that this build made the package, and that its bundles are not from a development build
1. Asks the CLI for Microsoft 365 for a token for your tenant
1. Checks that the site has the app catalog that `scope` names
1. Uploads the package. It replaces a package with the same file name
1. Deploys it, and asks SharePoint whether it is deployed, up to four times in 15 seconds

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

The plugin does not look for a catalog by itself, so that `config/heft.json` always says where a deploy goes. It asks the site in `siteUrl` for the address of the tenant app catalog and compares. A `siteUrl` of another site with the default `scope` fails, and so does the site of the tenant app catalog with `"scope": "site"`. If the account may not read that address, the plugin uploads nothing, for both scopes, because it cannot check the target.

`m365 spo tenant appcatalogurl get` prints the address of the tenant app catalog. Microsoft says that SharePoint can give no address (`null`) for a few minutes after the tenant app catalog is created.

### Sign in

The plugin runs `m365 util accesstoken get` and uses the token for this one deploy. The plugin keeps the token in memory, does not write it to a file, and never prints it, what the CLI wrote, or the text of an answer from SharePoint. The CLI itself saves its sign-in and tokens in files in your home folder, until `m365 logout`.

The Entra app that the CLI signs in with needs these permissions of **Office 365 SharePoint Online**. Permissions of Microsoft Graph with the same names do not count:

| Who signs in | Site app catalog | Tenant app catalog |
| --- | --- | --- |
| A person (delegated) | `AllSites.FullControl` | `AllSites.FullControl` |
| A build server, without a person (application) | `Sites.FullControl.All` | `Sites.FullControl.All` and `SharePointTenantSettings.ReadWrite.All` |

Microsoft plans to require `SharePointTenantSettings.ReadWrite.All` from January 31, 2027. Grant it before that date, or uploads to the tenant app catalog from a build server can stop working. See [Microsoft's page about this permission](https://learn.microsoft.com/sharepoint/dev/spfx/tenant-app-catalog-app-only-permissions).

- **The person** must be able to manage the app catalog, and to read the address of the tenant app catalog at the site in `siteUrl`. A site collection administrator who is not also a SharePoint administrator can deploy to the app catalog of their own site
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

Deploy from GitHub Actions, without a stored secret:

```yaml
jobs:
  deploy:
    runs-on: ubuntu-latest
    environment: sharepoint
    permissions:
      contents: read
      id-token: write
    concurrency: deploy-spfx
    env:
      APP_ID: ${{ vars.APP_ID }}
      TENANT_ID: ${{ vars.TENANT_ID }}
    steps:
      # check out the code and set up Node.js first
      - run: npm ci
      - run: npm install --global @pnp/cli-microsoft365
      - run: m365 login --authType federatedIdentity --appId "$APP_ID" --tenant "$TENANT_ID"
      - run: npm run build -- --deploy
```

**Run this job only from a protected branch or environment.** Whoever can start it can put code in your tenant. In the settings of the `sharepoint` environment, allow only your protected branch and ask for a reviewer. Give the Entra app a federated credential for that environment only, and never for pull requests.

Elsewhere, `m365 login --authType certificate` works too. SharePoint does not accept an app that signs in with a client secret. SharePoint does not support two deploys at the same time, so let only one job run.

## Troubleshooting

A message that ends with `Nothing was uploaded` changed nothing in the tenant.

- **`Not signed in: there is no "m365" command`** Install the CLI for Microsoft 365. When it is a development dependency of the project, start the build with `npm run` or `npx`.
- **`Not signed in: "m365" gave no token …`** Run `m365 login`, for the tenant in `siteUrl`. If the message has a code such as `AADSTS500011`, look it up in [Microsoft's list](https://learn.microsoft.com/entra/identity-platform/reference-error-codes).
- **`SharePoint did not accept the sign-in`** Sign in again. On a build server, check that the app signs in with a certificate or a federated identity.
- **`You have no rights to the app catalog …`, `The account that is signed in may not read at … which site has the tenant app catalog`** The person can have too few rights, or the app too few permissions. See [Sign in](#sign-in). On a build server that deploys to the tenant app catalog, check `SharePointTenantSettings.ReadWrite.All` first.
- **`There is no tenant app catalog …`, `There is no app catalog at …`** A SharePoint administrator must create the catalog, or turn it on for the site. Or `siteUrl` is wrong. If the tenant app catalog is new, wait a few minutes.
- **`There is no site at …`** Correct `siteUrl`.
- **`SharePoint did not say at … which site has the tenant app catalog`** The answer did not have the address, so the plugin stopped. Try again, and check `siteUrl`.
- **`The site … does not have the tenant app catalog`** Correct `siteUrl`, or set `scope` to `"site"`.
- **`The site … has the app catalog of the whole tenant`** Correct `siteUrl`, or remove `scope` if every site must get the solution.
- **`The "siteUrl" option is not the address of a SharePoint Online site`** Use the address of the site itself. Pages, libraries, the admin center and SharePoint Server do not work.
- **`There is no package at …`, `… is from an earlier build`** The task runs without SPFx's `package-solution` task before it. Compare `config/heft.json` with the snippet above, and do not use `--no-spppkg`.
- **`--deploy needs a production build`, `… is from a development build`** Run the whole production build again: `npm run build -- --deploy`. Adding `--production` to `heft package-solution` alone is not enough, because it packs the development bundle that is already there.
- **`SharePoint is limiting requests`** The plugin waited as long as SharePoint asked, up to three times and two minutes each. Wait, and deploy again.
- **`Could not upload …`** The package is not deployed. If the connection broke, the file can be in the app catalog. The app catalog of a site keeps its library when an administrator turns it off, so the plugin finds the library, and SharePoint can refuse the upload. Ask the administrator whether it is turned on.
- **`Uploaded …, but could not deploy it`** The new package is in the app catalog and is not deployed. Deploy again, or open the app catalog and deploy or delete it there.
- **`SharePoint accepted the deploy, but does not confirm it`** SharePoint did not say in time that the package is valid and deployed. Look at the package in the app catalog, which has a column for errors. It is safe to deploy again.
- **Sites still offer a web part after you removed the solution:** it was deployed with `skipFeatureDeployment`. Retracting and removing a solution can leave its web parts available in the sites that the app catalog serves. This was seen with the tenant app catalog, and was not tested with the app catalog of a site. Set `skipFeatureDeployment` to `false` in `config/heft.json` and in `config/package-solution.json`, raise `solution.version`, and deploy once more. Then retract the solution and remove it. If you already removed it, this works too.
- **Nothing happens with `npm run build --deploy`:** the `--` is missing. Use `npm run build -- --deploy`.
- **`The connection to … failed`** Behind a proxy, set `NODE_USE_ENV_PROXY=1` and `HTTPS_PROXY`.
- **`Unrecognized arguments: --deploy`** Only `heft package-solution` knows the flag.

A code and a request id in a message are SharePoint's. Give them to Microsoft support, or search for them.

## FAQ

### Does the app catalog deploy plugin deploy on every SPFx build?

No. `@andrewconnell/heft-app-catalog-deploy-plugin` deploys only when you run the build with `--deploy`, as in `npm run build -- --deploy`. Without the flag it does nothing: it asks for no sign-in and makes no network call. With the flag it changes a live tenant.

### How does the app catalog deploy plugin sign in to Microsoft 365?

`@andrewconnell/heft-app-catalog-deploy-plugin` has no sign-in of its own. It uses that of the [CLI for Microsoft 365](https://pnp.github.io/cli-microsoft365/): run `m365 login` first, and the plugin runs `m365 util accesstoken get` and uses the token for this one deploy.

The plugin keeps the token in memory, does not write it to a file, and never prints it.

### Can the app catalog deploy plugin deploy a development build or deploy from `heft start`?

No. With `--deploy`, `@andrewconnell/heft-app-catalog-deploy-plugin` fails a development build before it signs in, because a development package loads its code from your computer and does not work for other people. Watch mode fails too, because it would deploy again after each change, and `heft start` does not know the flag.

### Does the app catalog deploy plugin use the tenant app catalog or a site app catalog?

Either one. The `scope` option of `@andrewconnell/heft-app-catalog-deploy-plugin` is `"tenant"` by default, and `"site"` deploys to the app catalog of one site collection. The `siteUrl` option is the address of the site that has that catalog.

The plugin does not look for a catalog by itself. It checks that the site in `siteUrl` has the app catalog that `scope` names, and uploads nothing when it does not.

### Does the app catalog deploy plugin approve API permissions or add the app to a site?

No. `@andrewconnell/heft-app-catalog-deploy-plugin` uploads the `.sppkg` to the app catalog and deploys it there. Approve API permissions that the package asks for in the SharePoint admin center. Adding the app to a site, or updating it there, is also a separate step.

## Supported versions

- SPFx 1.22 to 1.24
- Node.js 22.22.2 or later, and 24.15.0 or later. SPFx 1.22 supports Node.js 22 only
- SharePoint Online. SharePoint Server is not supported
- Deploys to a real tenant were tested on macOS, with SPFx 1.24, Node.js 22 and a person who signs in. Deploys from a build server and from Windows were not
