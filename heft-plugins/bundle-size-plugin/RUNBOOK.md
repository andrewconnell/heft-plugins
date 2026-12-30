# Runbook: add @andrewconnell/heft-bundle-size-plugin to an SPFx project

For AI agents. Follow the steps in order.

## What this does

It adds a task that reports the size of each bundle in production builds. If the person wants it, the task also compares the sizes with a saved baseline, and fails the build when a bundle is over a limit.

It ends with a working build and an open pull request. It does not merge, deploy, or change source files or bundles.

## Check first

1. `package.json` lists `@microsoft/spfx-web-build-rig`. If it does not, stop: the project does not build with Heft, and this plugin does not work with gulp.
1. `node --version` fits `engines` in `package.json`, and is 22.22.2 or later, or 24.15.0 or later.
1. `npx heft build --clean --production` passes before you change anything. If it fails, stop and report the error.
1. `config/heft.json`: note whether it exists, and whether it already has a task that uses this package. If it does, keep its options and go to step 4. If `runIn` is `none`, the plugin is off and reports nothing: ask the person whether to turn it on.

## Ask the person first

- Save a baseline in `config/bundle-sizes.json`, and commit it? Suggest yes. It never fails the build
- Set limits? Suggest one for each web part, about 10% above the size that step 4 reports, rounded up to a whole 1,000 bytes. Sizes and limits are bytes before compression, so a browser downloads less. A bundle over its limit fails the production build, also on the build server
- Later, when a limit fails the build: make the bundle smaller, or raise the limit? Never raise a limit or replace the baseline without asking

If nobody can answer, add the task without options, and put these questions in the pull request.

## Steps

1. Create a branch.
1. Install the package with the project's package manager. For npm:

   ```bash
   npm install --save-dev @andrewconnell/heft-bundle-size-plugin
   ```

   Check: `package.json` lists it in `devDependencies`. npm may also sort the other packages in the file, which is harmless.

1. Add the task to `config/heft.json`. If the file exists, add only the `bundle-size` entry and keep everything else. If it does not, create it:

   ```json
   {
     "$schema": "https://developer.microsoft.com/json-schemas/heft/v0/heft.schema.json",
     "extends": "@microsoft/spfx-web-build-rig/profiles/default/config/heft.json",
     "phasesByName": {
       "build": {
         "tasksByName": {
           "bundle-size": {
             "taskPlugin": {
               "pluginPackage": "@andrewconnell/heft-bundle-size-plugin"
             }
           }
         }
       }
     }
   }
   ```

   Check: the file is valid JSON, and every task that was there before is still there.

1. Build for production. A development build is skipped by default:

   ```bash
   npx heft build --clean --production
   ```

   Check: the build passes, and the output has `[build:bundle-size] Bundle sizes in bytes, production build:` with a line for each bundle. Note the names and sizes.

1. If the person wants limits or a baseline, add `options` next to `pluginPackage`. Use the names from the report, and whole numbers of bytes without commas:

   ```json
   "options": {
     "limits": { "hello-world-web-part": 250000 },
     "baselineFile": "config/bundle-sizes.json"
   }
   ```

   Leave out the option that the person does not want. Then run `npx heft build --clean --production` twice.

   Check: both builds pass. Each bundle with a limit has `limit` in its line. With a baseline, the first build says `Saved the production sizes in config/bundle-sizes.json`, and the second shows `no change` for each bundle. `git check-ignore config/bundle-sizes.json` prints nothing.

1. If you set limits, prove that they work: change one to `1` and build again. Check: the build fails with `The bundle "…" has … bytes`. Put the limit back, build again, and check that it passes.
1. Run the project's production build, which is usually `npm run build`. Check: it passes.
1. `git status`. Check: it lists only `package.json`, the lockfile, `config/heft.json` and, with a baseline, `config/bundle-sizes.json`.
1. Commit those files. Push, and open a pull request.

## Update the baseline later

Only when the person asks. Delete the file, run `npx heft build --clean --production`, and commit the new file. If `runIn` is `all`, also run `npx heft build --clean`.

## Undo

1. Remove the change:
   - If it is a commit of its own, revert the commit, and install again with the project's package manager (`npm install`)
   - Otherwise, remove the `bundle-size` task from `config/heft.json`, delete `config/bundle-sizes.json`, and run `npm uninstall @andrewconnell/heft-bundle-size-plugin`. Delete `config/heft.json` if you created it and nothing else is in it
1. `npx heft build --clean --production`. Check: it passes, with no `[build:bundle-size]` lines.
1. If you removed it by hand, commit `package.json`, the lockfile, `config/heft.json` and, if there was one, the deleted `config/bundle-sizes.json`. Push, and open a pull request.

## Hand back

- The pull request link
- The size of each bundle, and the limits you set
- Whether there is a baseline, and how to update it
- Anything you skipped, and why
