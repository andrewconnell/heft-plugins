# Runbook: add @andrewconnell/heft-{{name}}-plugin to an SPFx project

For AI agents. Follow the steps in order.

## What this does

{{description}}

It ends with a working build and an open pull request. It does not merge, deploy, or change source files.

## Check first

1. `package.json` lists `@microsoft/spfx-web-build-rig`. If it does not, stop: the project does not build with Heft, and this plugin does not work with gulp.
1. `node --version` fits `engines` in `package.json`.
1. `npx heft build --clean` passes before you change anything. If it fails, stop and report the error.
1. `config/heft.json`: note whether it exists, and whether it already has a task that uses this package. If it does, check its options and go to step 4.

## Ask the person first

- TODO: each choice that is theirs, with the default you suggest

## Steps

1. Create a branch.
1. Install the package with the project's package manager. For npm:

   ```bash
   npm install --save-dev @andrewconnell/heft-{{name}}-plugin
   ```

   Check: `package.json` lists it in `devDependencies`. npm may also sort the other packages in the file, which is harmless.

1. Add the task to `config/heft.json`. If the file exists, add only the `{{name}}` entry and keep everything else. If it does not, create it:

   ```json
   {
     "$schema": "https://developer.microsoft.com/json-schemas/heft/v0/heft.schema.json",
     "extends": "@microsoft/spfx-web-build-rig/profiles/default/config/heft.json",
     "phasesByName": {
       "build": {
         "tasksByName": {
           "{{name}}": {
             "taskPlugin": {
               "pluginPackage": "@andrewconnell/heft-{{name}}-plugin",
               "options": {
                 "forbidden": "FIXME"
               }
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

   Check: the output has lines that start with `[build:{{name}}]`, and the build passes. If it fails on those lines, the plugin works and found a problem: ask the person, as above.

1. Run the project's production build, which is usually `npm run build`. Check: it passes.
1. Commit `package.json`, the lockfile and `config/heft.json`. Push, and open a pull request.

## Undo

If the change is a commit of its own, revert it and install again. Otherwise:

1. Remove the `{{name}}` task from `config/heft.json`. Delete the file if you created it and nothing else is in it.
1. `npm uninstall @andrewconnell/heft-{{name}}-plugin`
1. `npx heft build --clean`. Check: it passes, with no `[build:{{name}}]` lines.

## Hand back

- The pull request link
- What the plugin reported on the first build
- Anything you skipped, and why
