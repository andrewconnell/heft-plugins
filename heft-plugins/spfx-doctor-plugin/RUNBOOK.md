# Runbook: add @andrewconnell/heft-spfx-doctor-plugin to an SPFx project

For AI agents. Follow the steps in order.

## What this does

It adds a task that looks for package, bundle and Sass problems in every build, and reports them with a fix.

It ends with a working build and an open pull request. It does not merge or deploy, and does not fix what the plugin finds.

## Check first

1. `package.json` lists `@microsoft/spfx-web-build-rig`. If it does not, stop: the project does not build with Heft, and this plugin does not work with gulp.
1. `node --version` fits `engines` in `package.json`, and is 22.22.2 or later in 22.x, or 24.15.0 or later in 24.x. SPFx 1.24 also supports Node.js 26, on which this plugin is not tested yet: tell the person if the project uses it.
1. `npx heft build --clean` passes before you change anything. If it fails, stop and report the error.
1. `config/heft.json`: note whether it exists, and whether it already has a task that uses this package. If it does, check its options and go to step 4.

## Ask the person first

The first build shows the findings. Then ask:

- Turn on `strict`, so that a new finding fails the build? Suggest yes when there are no findings, and no when there are some
- Fix the findings? Suggest a separate pull request for that, because a fix can change package versions or how the solution looks. Never change `ignore` or packages without an answer

If nobody can answer, leave out the options. The plugin then only reports.

## Steps

1. Create a branch.
1. Install the package with the project's package manager. For npm:

   ```bash
   npm install --save-dev @andrewconnell/heft-spfx-doctor-plugin
   ```

   Check: `package.json` lists it in `devDependencies`. npm may also sort the other packages in the file, which is harmless.

1. Add the task to `config/heft.json`. If the file exists, add only the `spfx-doctor` entry and keep everything else. If it does not, create it:

   ```json
   {
     "$schema": "https://developer.microsoft.com/json-schemas/heft/v0/heft.schema.json",
     "extends": "@microsoft/spfx-web-build-rig/profiles/default/config/heft.json",
     "phasesByName": {
       "build": {
         "tasksByName": {
           "spfx-doctor": {
             "taskPlugin": {
               "pluginPackage": "@andrewconnell/heft-spfx-doctor-plugin"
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

   Check: the build passes, and the output has a line `[build:spfx-doctor] Checked the packages and … Sass files: …` and a line `[build:spfx-doctor] Checked … bundle: …`. Each ends with `no findings` or with a number of findings.

1. Copy the lines that start with `[build:spfx-doctor]` and an ID, such as `duplicate-package:`. These are the findings. "Findings" in `README.md` explains each ID.
1. Ask the person, as above. If the answer to `strict` is yes, add it next to `pluginPackage`:

   ```json
   "options": {
     "strict": true
   }
   ```

   Build again. Check: the build passes if there are no findings. If there are, it fails, and each error has `SPFx doctor, with the "strict" option`. Then the person fixes them first, or puts their IDs in `ignore`.

1. Run the project's production build, which is usually `npm run build`. Check: it passes. It can have other findings than the development build, because webpack leaves out more code.
1. Commit `package.json`, the lockfile and `config/heft.json`. Push, and open a pull request.

## Undo

If the change is a commit of its own, revert it and install again. Otherwise:

1. Remove the `spfx-doctor` task from `config/heft.json`. Delete the file if you created it and nothing else is in it.
1. `npm uninstall @andrewconnell/heft-spfx-doctor-plugin`
1. `npx heft build --clean`. Check: it passes, with no `[build:spfx-doctor]` lines.

## Hand back

- The pull request link
- Every finding, with its ID and fix, or that there are none
- Whether `strict` is on, and what is in `ignore`
- Anything you skipped, and why
