# Runbook: add @andrewconnell/heft-webpack-plugins-plugin to an SPFx project

For AI agents. Follow the steps in order.

## What this does

It adds a task that puts webpack plugins, listed in `config/heft.json`, in the project's webpack build.

It ends with a working build and an open pull request. It does not merge, deploy, or change source files. It does not move plugins out of `config/spfx-customize-webpack.js` or `config/webpack-patch.json`.

## Check first

1. `package.json` lists `@microsoft/spfx-web-build-rig`. If it does not, stop: the project does not build with Heft, and this plugin does not work with gulp.
1. `node --version` fits `engines` in `package.json`, and is 22.22.2 or later, or 24.15.0 or later.
1. `npx heft build --clean` passes before you change anything. If it fails, stop and report the error.
1. `config/heft.json`: note whether it exists, and whether it already has a task that uses this package. If it does, add to its `plugins` list in step 4, and keep the entries that are there.
1. `config/spfx-customize-webpack.js` and `config/webpack-patch.json`: if one exists, note which webpack plugins it adds, so that you do not add one twice.

## Ask the person first

- Which webpack plugins, with which options? If they did not say, suggest webpack's own `BannerPlugin` as a trial, as in step 4. It needs no other package
- May you install each package that is not in `package.json` yet? A webpack plugin runs code in the build. Say what each one does, and whether it sends data anywhere
- Does an option hold a secret? `config/heft.json` is in Git, so stop and ask how the project handles secrets. Do not write the secret in the file

## Steps

1. Create a branch.
1. Install the package with the project's package manager. For npm:

   ```bash
   npm install --save-dev @andrewconnell/heft-webpack-plugins-plugin
   ```

   Check: `package.json` lists it in `devDependencies`. npm may also sort the other packages in the file, which is harmless.

1. Install the webpack plugins that the person chose, also as development dependencies. Skip this for `webpack`: SPFx brings it, and another version can break the build. The exception is an error that gives you the command to install webpack: that command has the right version.

   Check: `package.json` lists each one.

1. Add the task to `config/heft.json`. If the file exists, add only the `webpack-plugins` entry and keep everything else. If it does not, create it. Replace the entry in `plugins` with the plugins that the person chose:

   ```json
   {
     "$schema": "https://developer.microsoft.com/json-schemas/heft/v0/heft.schema.json",
     "extends": "@microsoft/spfx-web-build-rig/profiles/default/config/heft.json",
     "phasesByName": {
       "build": {
         "tasksByName": {
           "webpack-plugins": {
             "taskPlugin": {
               "pluginPackage": "@andrewconnell/heft-webpack-plugins-plugin",
               "options": {
                 "plugins": [
                   {
                     "package": "webpack",
                     "export": "BannerPlugin",
                     "options": { "banner": "Built with Heft" }
                   }
                 ]
               }
             }
           }
         }
       }
     }
   }
   ```

   `export` is needed when the package has several webpack plugins, or when a named function creates the plugin and there is no default export that does. "Which export it uses" in `node_modules/@andrewconnell/heft-webpack-plugins-plugin/README.md` shows how to translate `require` and `import`.

   Check: the file is valid JSON, and every task that was there before is still there.

1. Build:

   ```bash
   npx heft build --clean
   ```

   Check: the build passes, and the output has a line that starts with `[build:webpack-plugins] Added` and names every plugin in the list. If the build fails with `Could not add "plugins[0]"`, the message says what to correct. "Troubleshooting" in `node_modules/@andrewconnell/heft-webpack-plugins-plugin/README.md` has each message.

1. Check that each webpack plugin did its work, such as a file that it writes. For `BannerPlugin`:

   ```bash
   grep -l "Built with Heft" dist/*
   ```

   Check: it lists a `.js` file.

1. Run the project's production build, which is usually `npm run build`. Check: it passes, and has the same `Added` line.
1. `git status`. Check: it lists only `package.json`, the lockfile and `config/heft.json`. If a webpack plugin wrote a file that is not ignored, ask the person where it belongs.
1. Commit those files. Push, and open a pull request.

## Undo

1. Remove the change:
   - If it is a commit of its own, revert the commit, and install again with the project's package manager (`npm install`)
   - Otherwise, remove the `webpack-plugins` task from `config/heft.json`, and run `npm uninstall @andrewconnell/heft-webpack-plugins-plugin` with the webpack plugins that you installed. Delete `config/heft.json` if you created it and nothing else is in it
1. Delete the files that the webpack plugins wrote outside `dist`. `heft build --clean` does not do that.
1. `npx heft build --clean`. Check: it passes, with no `[build:webpack-plugins]` lines.

## Hand back

- The pull request link
- The `Added` line from the build, and what showed that each plugin did its work
- The packages that you installed
- Anything you skipped, and why
