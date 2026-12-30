# Runbook: add @andrewconnell/heft-build-metrics-plugin to an SPFx project

For AI agents. Follow the steps in order.

## What this does

It adds a plugin that records the duration and result of each build in `temp/build-metrics.json`. The file stays on the computer.

It ends with a working build and an open pull request. It does not merge, deploy, or change source files.

## Check first

1. `package.json` lists `@microsoft/spfx-web-build-rig`. If it does not, stop: the project does not build with Heft, and this plugin does not work with gulp.
1. `node --version` fits `engines` in `package.json`, and is 22.22.2 or later, or 24.15.0 or later.
1. `npx heft build --clean` passes before you change anything. If it fails, stop and report the error.
1. `config/heft.json`: note whether it exists, and whether `heftPlugins` already has this package. If it does, check its options and go to step 4.
1. `temp/build-metrics.json` does not exist, or has `"version": 1` and `"builds"`. If it is something else, ask the person, as below.
1. `git check-ignore temp/build-metrics.json` prints the path. If it prints nothing, Git does not ignore `temp`: ask the person, as below.

## Ask the person first

Ask only if the checks above say so:

- Add `temp` to `.gitignore`? Suggest yes. The file changes in every build
- Which other file to use, if `temp/build-metrics.json` belongs to something else? Suggest `temp/metrics/builds.json`, in the `outputFile` option

## Steps

1. Create a branch.
1. Install the package with the project's package manager. For npm:

   ```bash
   npm install --save-dev @andrewconnell/heft-build-metrics-plugin
   ```

   Check: `package.json` lists it in `devDependencies`. npm may also sort the other packages in the file, which is harmless.

1. Add the plugin to `config/heft.json`. If the file exists, add only the entry to `heftPlugins` at the top level, and keep everything else. Create `heftPlugins` if it is not there. Do not put it in `phasesByName`. If the file does not exist, create it:

   ```json
   {
     "$schema": "https://developer.microsoft.com/json-schemas/heft/v0/heft.schema.json",
     "extends": "@microsoft/spfx-web-build-rig/profiles/default/config/heft.json",
     "heftPlugins": [
       {
         "pluginPackage": "@andrewconnell/heft-build-metrics-plugin"
       }
     ]
   }
   ```

   Check: every plugin and task that was there before is still there.

1. Build:

   ```bash
   npx heft build --clean
   ```

   Check: the build passes, and the output has a line that starts with `[lifecycle:build-metrics-plugin] Recorded this build in temp/build-metrics.json: success`. The file is another one if `outputFile` is set. Use that name in the next steps too.

1. Run the project's production build, which is usually `npm run build`. Check: it passes.
1. Show the file:

   ```bash
   node -e "console.table(require('./temp/build-metrics.json').builds, ['startedAt', 'command', 'production', 'result', 'durationMs'])"
   ```

   Check: the first build is still there, and the production build added one row for each Heft command that it runs. In a new project these are `test` and `package-solution`.

1. `git status`. Check: it does not list `temp`.
1. Commit `package.json`, the lockfile and `config/heft.json`. Push, and open a pull request.

## Undo

1. Remove the change:
   - If it is a commit of its own, revert the commit, and install again with the project's package manager (`npm install`)
   - Otherwise, remove the entry from `heftPlugins` in `config/heft.json`, and run `npm uninstall @andrewconnell/heft-build-metrics-plugin`. Delete `config/heft.json` if you created it and nothing else is in it
1. Delete `temp/build-metrics.json`, or the file in `outputFile`. It has the history, so ask the person first if they used it.
1. `npx heft build --clean`. Check: it passes, there are no `[lifecycle:build-metrics-plugin]` lines, and the file is not there again.

## Hand back

- The pull request link
- The table from step 6
- Anything you skipped, and why
