# Runbook: add @andrewconnell/heft-license-checker-plugin to an SPFx project

For AI agents. Follow the steps in order.

## What this does

It adds a task that writes the license of every production dependency to `temp/licenses.json` in every build. If the person gives a list of allowed licenses, any other license fails the build.

It ends with a working build and an open pull request. It does not merge or deploy, and does not change or remove a dependency. It does not decide which licenses are acceptable: the person does.

## Check first

1. `package.json` lists `@microsoft/spfx-web-build-rig`. If it does not, stop: the project does not build with Heft, and this plugin does not work with gulp.
1. `node --version` fits `engines` in `package.json`, and is 22.22.2 or later in 22.x, or 24.15.0 or later in 24.x. SPFx 1.24 also supports Node.js 26, on which this plugin is not tested yet: tell the person if the project uses it.
1. The project has a `node_modules` folder. If it uses Yarn Plug'n'Play, stop: the plugin does not support it.
1. `npx heft build --clean` passes before you change anything. If it fails, stop and report the error.
1. `config/heft.json`: note whether it exists, and whether it already has a task that uses this package. If it does, check its options and go to step 4.

## Ask the person first

The first build shows the licenses. Then ask:

- Fail the build for a license that is not on a list? If yes, which licenses go on it? Show every license that the first build found, with the number of packages. Do not suggest that a license is fine: that is a legal question
- For each package without a license, or with `SEE LICENSE IN …`: accept it? Show what its license file says. SPFx itself brings one, `@microsoft/microsoft-graph-client`

If nobody can answer, leave out the options. The plugin then only writes the report.

## Steps

1. Create a branch.
1. Install the package with the project's package manager. For npm:

   ```bash
   npm install --save-dev @andrewconnell/heft-license-checker-plugin
   ```

   Check: `package.json` lists it in `devDependencies`. npm may also sort the other packages in the file, which is harmless.

1. Add the task to `config/heft.json`. If the file exists, add only the `license-checker` entry and keep everything else. If it does not, create it:

   ```json
   {
     "$schema": "https://developer.microsoft.com/json-schemas/heft/v0/heft.schema.json",
     "extends": "@microsoft/spfx-web-build-rig/profiles/default/config/heft.json",
     "phasesByName": {
       "build": {
         "tasksByName": {
           "license-checker": {
             "taskPlugin": {
               "pluginPackage": "@andrewconnell/heft-license-checker-plugin"
             }
           }
         }
       }
     }
   }
   ```

   Check: every task that was there before is still there.

1. Build:

   ```bash
   npx heft build --clean
   ```

   Check: the build passes, and the output has a line `[build:license-checker] Found … production packages: …` and a line `[build:license-checker] Wrote temp/licenses.json`. A line that ends with `Install the packages again.` means that the install is not complete: install, and build again.

1. Ask the person, as above. If they want a list, add their answer next to `pluginPackage`. This has the licenses of a new SPFx project. Use the ones that the person named:

   ```json
   "options": {
     "allowed": [
       "MIT",
       "ISC",
       "0BSD",
       "Apache-2.0",
       "BSD-2-Clause",
       "BSD-3-Clause",
       "BlueOak-1.0.0",
       "https://aka.ms/spfx/license"
     ],
     "exceptions": ["@microsoft/microsoft-graph-client@1.7.2-spfx"]
   }
   ```

   Build again. Check: the output has a line that starts with `[build:license-checker] Every package is allowed`. If the build fails with `is not in "allowed"` or `has no license in its package.json`, the plugin works. Show those lines to the person, and change the options only after an answer.

1. Run the project's production build, which is usually `npm run build`. Check: it passes.
1. Commit `package.json`, the lockfile and `config/heft.json`. Push, and open a pull request.

## Undo

If the change is a commit of its own, revert it and install again. Otherwise:

1. Remove the `license-checker` task from `config/heft.json`. Delete the file if you created it and nothing else is in it.
1. `npm uninstall @andrewconnell/heft-license-checker-plugin`
1. `npx heft build --clean`. Check: it passes, with no `[build:license-checker]` lines.

## Hand back

- The pull request link
- What the plugin reported on the first build
- Anything you skipped, and why
