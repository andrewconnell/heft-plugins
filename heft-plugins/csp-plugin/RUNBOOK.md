# Runbook: add @andrewconnell/heft-csp-plugin to an SPFx project

For AI agents. Follow the steps in order.

## What this does

It adds a task that lists the origins that the solution's bundles load scripts from. SharePoint Online blocks scripts from origins that the tenant does not trust. If the person wants it, the task also fails the build for an origin that is not declared.

It ends with a working build and an open pull request. It does not merge, deploy, change source files, or change the tenant's policy. The list can miss addresses that are put together at run time, or passed through a function, an object or a package's own loader. So never call it complete, and never say that an empty list means that the solution loads no scripts.

## Check first

1. `package.json` lists `@microsoft/spfx-web-build-rig`. If it does not, stop: the project does not build with Heft, and this plugin does not work with gulp.
1. `node --version` fits `engines` in `package.json`, and is 22.22.2 or later, or 24.15.0 or later.
1. `npx heft build --clean` passes before you change anything. If it fails, stop and report the error.
1. `config/heft.json`: note whether it exists, and whether it already has a task that uses this package. If it does, check its options and go to step 4.

## Ask the person first

- After step 4, when you have the list: must an origin that is not declared fail the build? Suggest yes when the person knows every origin in the list, and no otherwise. With no, skip step 5
- Never add an origin to "Trusted script sources" in SharePoint yourself. That changes the policy of the whole tenant, and is up to its administrator

## Steps

1. Create a branch.
1. Install the package with the project's package manager. For npm:

   ```bash
   npm install --save-dev @andrewconnell/heft-csp-plugin
   ```

   Check: `package.json` lists it in `devDependencies`. npm may also sort the other packages in the file, which is harmless.

1. Add the task to `config/heft.json`. If the file exists, add only the `csp` entry and keep everything else. If it does not, create it:

   ```json
   {
     "$schema": "https://developer.microsoft.com/json-schemas/heft/v0/heft.schema.json",
     "extends": "@microsoft/spfx-web-build-rig/profiles/default/config/heft.json",
     "phasesByName": {
       "build": {
         "tasksByName": {
           "csp": {
             "taskPlugin": {
               "pluginPackage": "@andrewconnell/heft-csp-plugin"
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

   Check: the build passes, and the output has a line that starts with `[build:csp] Found`. Keep the list below it for the person. An origin with "Add it to" is a task for the tenant's administrator, and one with "SharePoint adds it" is not. One with "Change the address to https" is a task for the developers.

   If the build fails with `Could not read config/…`, that file is not valid JSON: ask the person before you change it.

1. Only if the person wants the build to fail for an origin that is not declared: add `options` next to `pluginPackage`, with every origin that the person agrees with. Use an empty list if there are none:

   ```json
   "options": {
     "declared": ["https://cdn.example.com"]
   }
   ```

   Build again. Check: it passes. Then remove one entry, or, if the list is empty, add the line `export const cspTest: string = 'https://not-declared.example.com/a.js';` to the end of a web part's `.ts` file, and build again. Check: it fails, and names the origin and the "declared" option. Undo that change.

1. Run the project's production build, which is usually `npm run build`. Check: it passes. Its list can be shorter, because unused code is left out.
1. Commit `package.json`, the lockfile and `config/heft.json`. Push, and open a pull request.

## Undo

If the change is a commit of its own, revert it and install again. Otherwise:

1. Remove the `csp` task from `config/heft.json`. Delete the file if you created it and nothing else is in it.
1. `npm uninstall @andrewconnell/heft-csp-plugin`
1. `npx heft build --clean`. Check: it passes, with no `[build:csp]` lines.

## Hand back

- The pull request link
- The list of origins, and for each one whether SharePoint adds it or an administrator must
- A line about a missing slash in `cdnBasePath`, if there is one
- That the list can miss addresses that are put together at run time, or passed through a function, an object or a package's own loader, also when it is empty. So the solution must be tested on a modern page
- Whether `declared` is set, and with what
- Anything you skipped, and why
