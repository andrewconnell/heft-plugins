# Runbook: add @andrewconnell/heft-stylelint-plugin to an SPFx project

For AI agents. Follow the steps in order.

## What this does

It adds a check of the project's stylesheets to every build.

It ends with a working build and an open pull request. It does not merge, deploy, or change stylesheets, unless the person asks for that.

## Check first

1. `package.json` lists `@microsoft/spfx-web-build-rig`. If it does not, stop: the project does not build with Heft, and this plugin does not work with gulp.
1. `node --version` fits `engines` in `package.json`, and is 22.22.2 or later, or 24.15.0 or later.
1. `npx heft build --clean` passes before you change anything. If it fails, stop and report the error.
1. `config/heft.json`: note whether it exists, and whether a task already uses this package. If one does, check its options and go to step 4. If one uses `@voitanos/heft-stylelint-plugin`, follow "Move from" in `README.md` in place of steps 2 and 3.
1. Note whether the project has a Stylelint config, such as `.stylelintrc`, `stylelint.config.mjs` or a `stylelint` key in `package.json`. The plugin uses it.

## Ask the person first

Ask only if step 4 finds errors in the project's stylesheets:

- Fix them, leave them out with `files`, or report them without failing the build (`"failOn": "never"`)? Suggest fixing up to about ten. For more, suggest `"failOn": "never"`, so that the fixes can be a later pull request

## Steps

1. Create a branch.
1. Install the package with the project's package manager. For npm:

   ```bash
   npm install --save-dev @andrewconnell/heft-stylelint-plugin
   ```

   Check: `package.json` lists it in `devDependencies`. npm may also sort the other packages in the file, which is harmless.

1. Add the task to `config/heft.json`. If the file exists, add only the `stylelint` entry and keep everything else. If it does not, create it:

   ```json
   {
     "$schema": "https://developer.microsoft.com/json-schemas/heft/v0/heft.schema.json",
     "extends": "@microsoft/spfx-web-build-rig/profiles/default/config/heft.json",
     "phasesByName": {
       "build": {
         "tasksByName": {
           "stylelint": {
             "taskPlugin": {
               "pluginPackage": "@andrewconnell/heft-stylelint-plugin"
             }
           }
         }
       }
     }
   }
   ```

   Check: the file is valid JSON, and every task that was there before is still there.

1. Build:

   ```bash
   npx heft build --clean
   ```

   Check: the output has a line such as `[build:stylelint] Stylelint 18.3.0: checked 1 file with …`, and the build passes. No other `[build:stylelint]` lines means that it found nothing. If it fails on lines that start with `[build:stylelint]`, the plugin works and found errors: ask the person, as above.

1. Prove that it catches a problem. Create `src/_stylelint-check.scss` with `a { color: #ggg; }`, and run the same build again.

   Check: the build fails, and names `src/_stylelint-check.scss` and `color-no-invalid-hex`. If the project's own config does not turn on that rule, the build passes: say so when you hand back.

1. Delete `src/_stylelint-check.scss`, and run the build once more. Check: the result is the same as in step 4.
1. Commit `package.json`, the lockfile and `config/heft.json`. Push, and open a pull request.

## Undo

If the change is a commit of its own, revert it and install again. Otherwise:

1. Remove the `stylelint` task from `config/heft.json`. Delete the file if you created it and nothing else is in it.
1. `npm uninstall @andrewconnell/heft-stylelint-plugin`
1. `npx heft build --clean`. Check: it passes, with no `[build:stylelint]` lines.

## Hand back

- The pull request link
- Which Stylelint config applies: the project's, or the bundled one
- What the plugin reported on the first build
- Anything you skipped, and why
