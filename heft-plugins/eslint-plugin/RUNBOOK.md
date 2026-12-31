# Runbook: add @andrewconnell/heft-eslint-plugin to an SPFx project

For AI agents. Follow the steps in order.

## What this does

It replaces the SPFx lint task with one that uses the project's own ESLint and config, in the builds that the person chooses, and in watch mode.

It ends with a working build and an open pull request. It does not merge, deploy, change source files or the ESLint config, or install another ESLint, unless the person asks for that.

## Check first

1. `package.json` lists `@microsoft/spfx-web-build-rig`. If it does not, stop: the project does not build with Heft, and this plugin does not work with gulp.
1. `node --version` fits `engines` in `package.json`, and is 22.22.2 or later, or 24.15.0 or later.
1. `package.json` lists `eslint`, and the project folder has an ESLint config: `eslint.config.js` for ESLint 9, `.eslintrc.js` for ESLint 8. If one is missing, stop and ask: the project does not lint now.
1. `npx heft build --clean` passes before you change anything. If it fails, stop and report the error. Note the warnings that start with `[build:lint]`.
1. `config/heft.json`: note whether it exists, and whether it has a `lint` task. If that task uses this package, check its options and go to step 4. If it has something else, such as `"lint": null` or options for the SPFx lint task, ask the person before you replace it.
1. Search `package.json`, the scripts and the CI files for `--fix` in a `heft` command, and for `lint.sarif`. The plugin has neither. If you find one, tell the person before you continue.

## Ask the person first

- Which builds must lint? Suggest all, which is the default. With `"runIn": "production"` or `"development"`, nothing lints the other builds
- Only if step 4 finds errors that the SPFx lint task did not report: fix them, or report them without failing the build (`"failOn": "never"`)? Suggest fixing them

## Steps

1. Create a branch.
1. Install the package with the project's package manager. For npm:

   ```bash
   npm install --save-dev @andrewconnell/heft-eslint-plugin
   ```

   Check: `package.json` lists it in `devDependencies`, and the version of `eslint` did not change. npm may also sort the other packages in the file, which is harmless.

1. Replace the plugin of the `lint` task in `config/heft.json`. If the file exists, add only the `lint` entry and keep everything else. If it does not, create it:

   ```json
   {
     "$schema": "https://developer.microsoft.com/json-schemas/heft/v0/heft.schema.json",
     "extends": "@microsoft/spfx-web-build-rig/profiles/default/config/heft.json",
     "phasesByName": {
       "build": {
         "tasksByName": {
           "lint": {
             "$taskPlugin.inheritanceType": "replace",
             "taskPlugin": {
               "pluginPackage": "@andrewconnell/heft-eslint-plugin"
             }
           }
         }
       }
     }
   }
   ```

   If the person chose other builds, add `"options": { "runIn": "production" }` or `"development"` next to `pluginPackage`.

   Check: the file is valid JSON, and every task that was there before is still there.

1. Build. If the person chose production builds only, add `--production` here and in the next steps:

   ```bash
   npx heft build --clean
   ```

   Check: the output has a line such as `[build:lint] ESLint 9.37.0: checked 4 files with eslint.config.js`, it does not have `Using ESLint version`, and the build passes. If it fails with `sarifLogPath`, the line with `$taskPlugin.inheritanceType` is missing. If it fails on lines that name a file in `src`, the plugin works and found errors: ask the person, as above.

1. Prove that it catches a problem. Create `src/eslintCheck.ts`, and run the same build again:

   ```ts
   async function check(): Promise<void> {
     return Promise.resolve();
   }

   check();

   export {};
   ```

   Check: the build fails, and names `src/eslintCheck.ts:5:1` and `no-floating-promises`. With `"failOn": "never"`, the build passes instead, and the output has that line as a warning. If the project's own config does not turn on that rule, the build passes: say so when you hand back.

1. Delete `src/eslintCheck.ts`, and run the build once more. Check: the result is the same as in step 4.
1. Run the project's production build, which is usually `npm run build`. Check: it passes. With `"runIn": "development"`, it also has the warning `Nothing lints this production build`, which is expected.
1. Commit `package.json`, the lockfile and `config/heft.json`. Push, and open a pull request.

## Undo

If the change is a commit of its own, revert it and install again. Otherwise:

1. Remove the `lint` task from `config/heft.json`. Delete the file if you created it and nothing else is in it.
1. `npm uninstall @andrewconnell/heft-eslint-plugin`
1. `npx heft build --clean`. Check: it passes, and has the line `[build:lint] Using ESLint version …` again. The SPFx lint task is back.

## Hand back

- The pull request link
- Which builds lint now, and which do not
- The ESLint version and the config that it uses
- Problems on the first build that the SPFx lint task did not report, and the other way around
- That `heft build --fix` and `release/analysis-logs/lint.sarif` are gone
- Anything you skipped, and why
