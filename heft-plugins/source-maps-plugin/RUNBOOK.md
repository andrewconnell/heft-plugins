# Runbook: add @andrewconnell/heft-source-maps-plugin to an SPFx project

For AI agents. Follow the steps in order.

## What this does

It adds a task that creates source maps in production builds. If the person wants it, it also points the bundles to a folder where the person publishes the maps, or adds the maps to the `.sppkg` file.

It ends with a working build and an open pull request. It does not merge, deploy, upload the maps, or change source files.

## Check first

1. `package.json` lists `@microsoft/spfx-web-build-rig`. If it does not, stop: the project does not build with Heft, and this plugin does not work with gulp.
1. `node --version` fits `engines` in `package.json`, and is 22.22.2 or later, or 24.15.0 or later.
1. `npx heft build --clean --production` passes before you change anything. If it fails, stop and report the error.
1. `ls dist/*.map` and `grep -o "sourceMappingURL=.\{0,80\}" dist/*.js` find nothing. If one of them finds something, the project already creates maps. A `data:` address means that the source code is in the bundles that are deployed now: tell the person at once.
1. `grep -ns "devtool\|SourceMapDevToolPlugin" config/spfx-customize-webpack.js config/webpack-patch.json` finds nothing. `grep` then ends with exit code 1, or 2 if one of the files does not exist, which is normal. If `config/webpack-patch.json` exists, search each file in its `patchFiles` too, and every file that these files load. Do this also when the check before found nothing: SPFx drops the maps of a setting such as `inline-source-map`, and this plugin makes the setting take effect. If you find a setting for production builds, ask the person, as below.
1. `grep -ns "css-loader" config/spfx-customize-webpack.js config/webpack-patch.json` finds nothing. Search the same patch files as in the check before. If it finds a rule, its options need `sourceMap: false`, because this plugin makes `css-loader` write the source code of the style sheets into the bundles otherwise, and then fails the production build. Ask the person, as below.
1. `config/heft.json`: note whether it exists, and whether it already has a task that uses this package. If it does, check its options and go to step 4. If the installed version is 0.1.0 and the check before found a `css-loader` rule without `sourceMap: false`, update the package first, and tell the person: the deployed bundles can contain the source of the style sheets, so they must deploy the new package after this work.
1. `git check-ignore dist release sharepoint/solution/debug` prints all three paths. If it does not, tell the person: the maps in `dist` must not be committed.

## Ask the person first

**Source maps contain the source code.** Ask where the maps should go, and say who can read them. If nobody answers, use the first choice.

- **Only in `dist`?** Suggest this one. The maps stay on the computer that builds, and the bundles do not mention them
- **In a folder on a server?** Everyone who can open the address can read the code, and the address is in every bundle. Ask for the address, and who copies the maps there after each build. Never put a password or a token in the address
- **In the package?** Everyone who gets the `.sppkg` file or can load the bundles can read the code. If the tenant uses the public Microsoft 365 CDN, that is everyone on the internet, without a sign-in. Do this only when the person says that it is acceptable

Ask this only if the project sets `devtool` or already creates maps:

- Remove the project's own setting? Suggest yes. With this plugin, a setting that puts the map in the bundles, such as `inline-source-map` or `eval-source-map`, fails the production build. With `source-map`, the deployed bundles point to maps that are not there. If the person needs the setting in development builds, set it only when `config.mode` is not `production`

Ask this only if the project has its own rule with `css-loader`:

- Set `sourceMap` to `false` in the options of `css-loader`? Suggest yes. It changes nothing in what the style sheets do. Development builds then have no maps for these style sheets

## Steps

1. Create a branch.
1. Install the package with the project's package manager. For npm:

   ```bash
   npm install --save-dev @andrewconnell/heft-source-maps-plugin
   ```

   Check: `package.json` lists it in `devDependencies`. npm may also sort the other packages in the file, which is harmless.

1. Add the task to `config/heft.json`. If the file exists, add only the `source-maps` entry and keep everything else. If it does not, create it:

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
           }
         }
       }
     }
   }
   ```

   Only if the person chose a server, add the address next to `pluginPackage`:

   ```json
   "options": {
     "sourceMappingUrl": "https://maps.example.com/my-solution/"
   }
   ```

   Only if the person chose the package, add this phase next to `build`, and keep the task in `build`:

   ```json
   "package-solution": {
     "tasksByName": {
       "source-maps": {
         "taskDependencies": ["package-solution"],
         "taskPlugin": {
           "pluginPackage": "@andrewconnell/heft-source-maps-plugin",
           "options": {
             "includeInPackage": true
           }
         }
       }
     }
   }
   ```

   Check: the file is valid JSON, and every task that was there before is still there.

1. Build:

   ```bash
   npx heft build --clean --production
   ```

   Check: the build passes, the output has a line that starts with `[build:source-maps] Created source maps in dist:`, and `ls dist/*.map` finds the files. If it fails with `These bundles contain their source map`, the project sets `devtool` itself: ask the person, as above. If it fails with `These bundles contain the source map of a module`, a `css-loader` rule has no `sourceMap: false`: ask the person, as above. Do not try to get past this error in another way. After the correction, run the same command again, with `--clean`, and do not package before it passes. If the person has watch mode running, it must be started again, because it reads the webpack files only when it starts.

1. Check where the bundles point to:

   ```bash
   grep -o "sourceMappingURL=.\{0,200\}" dist/*.js
   ```

   Check: it finds nothing, which makes `grep` end with exit code 1. If `sourceMappingUrl` is set, it finds that address and the name of the map instead, for each bundle that has a map. If it finds anything else, the project sets `devtool` itself: ask the person, as above.

1. Create the package:

   ```bash
   npx heft package-solution --production
   ```

   Check: it passes. If `includeInPackage` is on, the output has a line that starts with `[package-solution:source-maps] Added source maps to`, and `unzip -l sharepoint/solution/*.sppkg` lists the `.map` files. If it is off, that list has no `.map` file. A line about files without a source map is normal for files with `Strings` in their name.

1. Run the project's production build, which is usually `npm run build`. Check: it passes.
1. `git status`. Check: it lists no `.map` file.
1. Commit `package.json`, the lockfile and `config/heft.json`. Add the webpack file if you changed it. Push, and open a pull request. Say in it where the maps go, and who can read them.

## Undo

1. Remove the change:
   - If it is a commit of its own, revert the commit, and install again with the project's package manager (`npm install`)
   - Otherwise, remove each `source-maps` task from `config/heft.json`, and run `npm uninstall @andrewconnell/heft-source-maps-plugin`. Delete `config/heft.json` if you created it and nothing else is in it. The packages in `package.json` stay in the order that npm gave them, which is harmless
1. `npx heft build --clean --production`. Check: it passes, there are no `[build:source-maps]` lines, and `ls dist/*.map` finds nothing.
1. `npx heft package-solution --production`, because an older package can still have maps. Check: `unzip -l sharepoint/solution/*.sppkg` lists no `.map` file.
1. Maps that were deployed or published stay there. Tell the person: they must deploy the new package, and delete the maps from the server.

## Hand back

- The pull request link
- Where the maps go, and who can read them there
- With `sourceMappingUrl`: that the `.map` files from `dist` must be copied to that folder after each production build
- With `includeInPackage`: that a person should deploy the package to a test site first, and check there who can open the maps
- Anything you skipped, and why
