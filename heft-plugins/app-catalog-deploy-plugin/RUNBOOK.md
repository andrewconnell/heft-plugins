# Runbook: add @andrewconnell/heft-app-catalog-deploy-plugin to an SPFx project

For AI agents. Follow the steps in order.

## What this does

It adds a task that can upload the project's `.sppkg` to a SharePoint app catalog and deploy it. The task does nothing until somebody runs the build with `--deploy`.

It ends with a working build and an open pull request. It does not merge, and does not change source files. It deploys only if the person approves that deploy, in the last part.

**`--deploy` changes a live tenant that other people use. Never run it to try the plugin, to check your work, or because an earlier deploy was approved.**

## Check first

1. `package.json` lists `@microsoft/spfx-web-build-rig`. If it does not, stop: the project does not build with Heft, and this plugin does not work with gulp.
1. `node --version` fits `engines` in `package.json`, and is 22.22.2 or later, or 24.15.0 or later.
1. `npm run build` passes before you change anything, and makes a `.sppkg` in `sharepoint/solution`. If it fails, stop and report the error.
1. The `build` script in `package.json`: note whether its last command is `heft package-solution --production`.
1. `config/heft.json`: note whether it exists, and whether it already has a task that uses this package. If it does, check its options and go to step 4.

## Ask the person first

Before you change `config/heft.json`:

- Which app catalog: the address of its site, and whether it is the tenant's (`scope` is `tenant`, the default) or a site collection's own (`site`)? Never guess the address, and never look for it with a sign-in that you find on the computer
- Must the solution be available at once, without adding it to a site (`skipFeatureDeployment`)? Suggest no, the default
- Is it fine that the address is in the repository? Ask only if the repository is public

Before **each** `--deploy`: the approval in "Deploy, only with approval" below. A yes to the pull request or to an earlier deploy is not an approval.

Never ask for a password, a secret or a token, and never run `m365 util accesstoken get` yourself, because it prints a token. The person runs `m365 login`.

## Steps

1. Create a branch.
1. Install the package with the project's package manager. For npm:

   ```bash
   npm install --save-dev @andrewconnell/heft-app-catalog-deploy-plugin
   ```

   Check: `package.json` lists it in `devDependencies`. npm may also sort the other packages in the file, which is harmless.

1. Add the task to `config/heft.json`, with the person's address in `siteUrl`. If the file exists, add only the `app-catalog-deploy` entry and keep everything else. If it does not, create it:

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

   For the app catalog of a site collection, add `"scope": "site"` to `options`.

   Check: the file is valid JSON, and every task that was there before is still there.

1. Build, without `--deploy`:

   ```bash
   npm run build
   ```

   Check: the build passes, and the output has `[package-solution:app-catalog-deploy] Nothing deployed. To deploy to the tenant app catalog at …, run: npm run build -- --deploy`, or `the site app catalog`, with the right address.

1. Check that Heft knows the flag:

   ```bash
   npx heft package-solution --help
   ```

   Check: the list has `--deploy`. This command deploys nothing. It prints the help and then exits with code 1, with or without this plugin. That is Heft, and not a problem.

1. `git status`. Check: it does not list the `.sppkg`. If it does, do not commit it. New SPFx projects ignore `*.sppkg`, so ask the person whether to add that line to `.gitignore`. If Git already tracks the file, leave that as it is, undo the change to it with `git restore <file>`, and tell the person.
1. Commit `package.json`, the lockfile and `config/heft.json`. Push, and open a pull request. Stop here, unless the person asked for a deploy.

### Deploy, only with approval

Do this only when the person asks for a deploy. Do all of it again for each deploy.

1. Ask the person to install the CLI for Microsoft 365 if `m365` is missing (`npm install --global @pnp/cli-microsoft365`), and to sign in with `m365 login`.
1. Ask the person to run `m365 status`, and to confirm that it shows the right account and tenant.
1. Tell the person exactly this, with the values of this project, and wait for a clear yes:
   - The target: the address in `siteUrl`, and whether it is the tenant's app catalog or a site's
   - The package: its file name, and `solution.version` in `config/package-solution.json`
   - That it replaces a package with the same file name, and that sites that use the solution can get the new code at once
   - Whether `skipFeatureDeployment` makes it available everywhere that the catalog serves
   - The branch and commit that you build from, and any changes that are not committed
1. Only after the yes, run once:

   ```bash
   npm run build -- --deploy
   ```

   If the last command of the `build` script is not `heft package-solution --production`, run `npm run build`, and then `npx heft package-solution --production --deploy`. Never run the second command alone, or after a development build: it packs what the last build made.

   Check: the last line of the task is `Deployed … to …`, with the target that the person approved.

1. If it fails, do not run it again by yourself, also when the message says that this is safe: a second run is a new deploy that needs its own approval. Report the message. `Nothing was uploaded` means that the tenant did not change. `Uploaded …` means that it did: the rest of the message says whether the new package is deployed.

## Undo

If the solution was deployed with `skipFeatureDeployment` and must go from the tenant too, undo the deploy first, as described at the end of this section. That needs one more deploy with this plugin, so do not remove the task yet.

Undo the change to the project:

1. If it is a commit of its own, revert it, and install again with the project's package manager (`npm install`). Otherwise, remove the `app-catalog-deploy` task from `config/heft.json`, and run `npm uninstall @andrewconnell/heft-app-catalog-deploy-plugin`. Delete `config/heft.json` if you created it and nothing else is in it.
1. `npm run build`. Check: it passes, with no `[package-solution:app-catalog-deploy]` lines.

That does not undo a deploy. A deploy is undone in the tenant, and that also needs the person's approval, with the target named first, because it can break the sites that use the solution:

- **The solution was there before:** build and deploy the last good commit, with a higher `solution.version`. Or the person restores the earlier file from the version history of the **Apps for SharePoint** library, and deploys it
- **The solution was new, and was deployed with `skipFeatureDeployment`:** first set `skipFeatureDeployment` to `false` in `config/heft.json` and in `config/package-solution.json`, raise `solution.version`, and deploy once more, with the approval that each deploy needs. Without this, sites can still offer its web parts after it is removed (seen with the tenant app catalog, not tested with the app catalog of a site). If it is already removed, do the same. Then retract and remove it, as below. Only after that, undo the change to the project
- **The solution was new:** the person retracts it, which stops it in every site that uses it, and then removes it. In the app catalog, or with the CLI:

  ```bash
  m365 spo app list
  m365 spo app retract --id <id>
  m365 spo app remove --id <id>
  ```

  For the app catalog of a site collection, add `--appCatalogScope sitecollection --appCatalogUrl <siteUrl>` to each command.

## Hand back

- The pull request link
- The app catalog that the project is set to deploy to
- For each deploy: who approved it, the target, the package and version, and the last line of the output. If there was none, say that nothing was deployed
- API permissions that the package asks for in `config/package-solution.json` (`webApiPermissionRequests`), which an administrator approves in the SharePoint admin center
- Anything you skipped, and why
