# Runbook: add @andrewconnell/heft-webpack-config-dump-plugin to an SPFx project

For AI agents. Follow the steps in order.

## What this does

It adds a task that writes the final webpack config to `temp/webpack/config` in every build.

It ends with a working build and an open pull request. It does not merge, deploy, or change the webpack config or source files.

## Check first

1. `package.json` lists `@microsoft/spfx-web-build-rig`. If it does not, stop: the project does not build with Heft, and this plugin does not work with gulp.
1. `node --version` fits `engines` in `package.json`, and is 22.22.2 or later, or 24.15.0 or later.
1. `npx heft build --clean` passes before you change anything. If it fails, stop and report the error.
1. `config/heft.json`: note whether it exists, and whether it already has a task that uses this package. If it does, check its options and go to step 4.
1. `git check-ignore temp/webpack/config/webpack.json` prints the path. If it prints nothing, Git does not ignore `temp`: ask the person, as below.

## Ask the person first

Ask only if Git does not ignore `temp`:

- Add `temp` to `.gitignore`? Suggest yes. The file can hold paths and settings that do not belong in Git

Never commit the file, or paste it in an issue, a pull request or a chat, unless the person asks for that. The plugin hides the secrets that it can recognize, and cannot recognize all of them.

## Steps

1. Create a branch.
1. Install the package with the project's package manager. For npm:

   ```bash
   npm install --save-dev @andrewconnell/heft-webpack-config-dump-plugin
   ```

   Check: `package.json` lists it in `devDependencies`. npm may also sort the other packages in the file, which is harmless.

1. Add the task to `config/heft.json`. If the file exists, add only the `webpack-config-dump` entry and keep everything else. If it does not, create it:

   ```json
   {
     "$schema": "https://developer.microsoft.com/json-schemas/heft/v0/heft.schema.json",
     "extends": "@microsoft/spfx-web-build-rig/profiles/default/config/heft.json",
     "phasesByName": {
       "build": {
         "tasksByName": {
           "webpack-config-dump": {
             "taskPlugin": {
               "pluginPackage": "@andrewconnell/heft-webpack-config-dump-plugin"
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

   Check: the build passes, and the output has `[build:webpack-config-dump] Wrote temp/webpack/config/webpack.dev.json`. The folder is another one if `outputFolder` is set.

1. Check that the file is complete:

   ```bash
   node -p "JSON.parse(require('fs').readFileSync('temp/webpack/config/webpack.dev.json', 'utf8')).plugins.map((plugin) => plugin.\$class)"
   ```

   Check: the list has `DefinePlugin` and `ManifestPlugin`. If the project has more than one webpack config, the file is a list: add `[0]` before `.plugins`.

1. Run the project's production build, which is usually `npm run build`. Check: it passes, and `temp/webpack/config/webpack.json` exists.
1. `git status`. Check: it does not list `temp`.
1. Commit `package.json`, the lockfile and `config/heft.json`. Push, and open a pull request.

## Undo

If the change is a commit of its own, revert it and install again. Otherwise:

1. Remove the `webpack-config-dump` task from `config/heft.json`. Delete the file if you created it and nothing else is in it.
1. `npm uninstall @andrewconnell/heft-webpack-config-dump-plugin`
1. Delete `temp/webpack/config`.
1. `npx heft build --clean`. Check: it passes, with no `[build:webpack-config-dump]` lines.

## Hand back

- The pull request link
- The names of the files that the builds wrote
- Anything you skipped, and why
