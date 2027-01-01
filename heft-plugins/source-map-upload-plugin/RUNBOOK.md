# Runbook: add @andrewconnell/heft-source-map-upload-plugin to an SPFx project

For AI agents. Follow the steps in order.

## What this does

It adds a task that uploads the source maps of each production build to a private container in Azure Blob Storage, and then deletes them from the build output. If the project creates no source maps yet, it also adds `@andrewconnell/heft-source-maps-plugin`.

It ends with a working build and an open pull request. It does not merge, deploy, change source files, or create or change a storage account, a container or a role in Azure.

**Never use a key, a SAS token or a connection string.** Do not ask for one, and do not put one in `config/heft.json`. Never set `AZURE_LOG_LEVEL`: with `info` or `verbose`, Microsoft's sign-in library can print an access token.

## Check first

1. `package.json` lists `@microsoft/spfx-web-build-rig`. If it does not, stop: the project does not build with Heft, and this plugin does not work with gulp.
1. `node --version` fits `engines` in `package.json`, and is 22.22.2 or later, or 24.15.0 or later.
1. `npx heft build --clean --production` passes before you change anything. If it fails, stop and report the error.
1. `config/heft.json`: note whether it exists, and whether it has tasks that use `@andrewconnell/heft-source-maps-plugin` or this package. If this package is there, check its options and go to step 4.
1. No task in `config/heft.json` has `"includeInPackage": true`. If one does, the project publishes its maps in the package, which is the opposite: ask the person, as below.
1. `grep -ns "devtool\|SourceMapDevToolPlugin" config/spfx-customize-webpack.js config/webpack-patch.json` finds nothing. `grep` then ends with exit code 1, or 2 if a file does not exist, which is normal. If `config/webpack-patch.json` exists, search each file in its `patchFiles` too. If you find a setting for production builds, ask the person, as below.
1. Find the places that run a production build, which is usually `npm run build`: pipeline files, scripts and other developers.

## Ask the person first

- The address of the storage account and the name of the container? Never guess them, and never look for them with a sign-in that you find on the computer. The container must exist, with the access level **Private**, and must not be the one that serves the bundles
- Which folder in the container (`pathPrefix`)? Suggest the name of the solution. If they use Application Insights, suggest the path that the bundles have in their address
- May a build on this computer upload maps, with the person's own Azure sign-in? The steps need it. The files stay in the container, and the plugin never deletes them. Without a yes, do steps 1 to 3, skip 4 to 6, and say so
- Does every place that runs a production build sign in to Azure with an account that has the role **Storage Blob Data Contributor** on the container? If not, those builds will fail
- Is it fine that the address of the storage account is in the repository? Ask only if the repository is public

Ask these only if you found them:

- Remove the task with `includeInPackage`? Without a yes, stop: the two do not work together
- Remove the project's own `devtool` setting? Suggest yes. If the person needs it in development builds, set it only when `config.mode` is not `production`

The person runs `az login`. Never ask for a password, a key or a token.

## Steps

1. Create a branch.
1. Install the packages with the project's package manager. For npm:

   ```bash
   npm install --save-dev @andrewconnell/heft-source-maps-plugin @andrewconnell/heft-source-map-upload-plugin
   ```

   Check: `package.json` lists both in `devDependencies`. npm may also sort the other packages in the file, which is harmless.

1. Add the tasks to `config/heft.json`, with the person's values. If the file exists, add only the tasks that are missing, and keep everything else. If it does not, create it:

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

   Check: the file is valid JSON, and every phase and task that was there before is still there. Then run `npx heft build --clean`. It passes, and has the line `Uploaded nothing: only production builds upload source maps.`

1. Prove that a failed upload keeps the maps. Change `container` to `source-map-upload-proof-does-not-exist`, and build:

   ```bash
   npx heft build --clean --production
   ```

   Check: it fails with `There is no such container` or with `may not do this`, and `ls dist/*.map` finds the files. If it says `Not signed in to Azure`, ask the person to run `az login`. Then put the right name back.

1. Run the same build again.

   Check: it passes, the output has a line that starts with `[build:source-map-upload] Uploaded to` or `Already in`, with the right address, and `find dist release -name "*.map"` finds nothing. If it fails, every map is still there: report the message. Do not change a role, a network setting or an access level in Azure.

1. Run the project's production build, which is usually `npm run build`, and look into the package:

   ```bash
   unzip -l sharepoint/solution/*.sppkg
   ```

   Check: the build passes, and the list has the bundles and no `.map` file.

1. `git status`. Check: it lists `package.json`, the lockfile and `config/heft.json`, and `container` has the right name. If it also lists files that the build made, such as `sharepoint/`, do not commit them.
1. Commit these files. Push, and open a pull request. Say in it where the maps go, and which role the builds need.

## Undo

1. Remove the change:
   - If it is a commit of its own, revert the commit, and install again with the project's package manager (`npm install`)
   - Otherwise, remove the `source-map-upload` task from `config/heft.json`, and run `npm uninstall @andrewconnell/heft-source-map-upload-plugin`. Do the same with `source-maps` and `@andrewconnell/heft-source-maps-plugin` if you added them. Delete `config/heft.json` if you created it and nothing else is in it
1. `npx heft build --clean --production`. Check: it passes, and has no `[build:source-map-upload]` lines.
1. The uploaded maps stay in the container. Tell the person, who can delete them.

## Hand back

- The pull request link
- Where the maps go, and the names of those that you uploaded
- The places that must sign in to Azure for a production build, and the role that their account needs: **Storage Blob Data Contributor** on the container
- That people who read the maps need **Storage Blob Data Reader**
- Anything you skipped, and why
