# Runbook: add @andrewconnell/heft-bundle-analyzer-plugin to an SPFx project

For AI agents. Follow the steps in order.

## What this does

It adds a task that writes an HTML report of what is in the bundles to `temp/bundle-analyzer/report.html` in every production build. It never opens a browser or starts a server.

It ends with a working build and an open pull request. It does not merge, deploy, or change the bundles or source files.

## Check first

1. `package.json` lists `@microsoft/spfx-web-build-rig`. If it does not, stop: the project does not build with Heft, and this plugin does not work with gulp.
1. `node --version` fits `engines` in `package.json`, and is 22.22.2 or later, or 24.15.0 or later.
1. `npx heft build --clean` passes before you change anything. If it fails, stop and report the error.
1. `config/heft.json`: note whether it exists, and whether it already has a task that uses this package. If it does, check its options and go to step 4.
1. `git check-ignore temp/bundle-analyzer/report.html` prints the path. If it prints nothing, Git does not ignore `temp`: ask the person, as below.
1. `config/spfx-customize-webpack.js`: note whether it exists and uses `webpack-bundle-analyzer`. If it does, ask the person, as below.

## Ask the person first

Ask only what applies:

- Git does not ignore `temp`: add `temp` to `.gitignore`? Suggest yes. The report has the names and folders of the source files
- The project already has an analyzer in `config/spfx-customize-webpack.js`: remove it? Suggest keeping it in this pull request. The two work next to each other when they write to different files

## Steps

1. Create a branch.
1. Install the package with the project's package manager. For npm:

   ```bash
   npm install --save-dev @andrewconnell/heft-bundle-analyzer-plugin
   ```

   Check: `package.json` lists it in `devDependencies`. npm may also sort the other packages in the file, which is harmless.

1. Add the task to `config/heft.json`. If the file exists, add only the `bundle-analyzer` entry and keep everything else. If it does not, create it:

   ```json
   {
     "$schema": "https://developer.microsoft.com/json-schemas/heft/v0/heft.schema.json",
     "extends": "@microsoft/spfx-web-build-rig/profiles/default/config/heft.json",
     "phasesByName": {
       "build": {
         "tasksByName": {
           "bundle-analyzer": {
             "taskPlugin": {
               "pluginPackage": "@andrewconnell/heft-bundle-analyzer-plugin"
             }
           }
         }
       }
     }
   }
   ```

   Check: the file is valid JSON, and every task that was there before is still there.

1. Build for production:

   ```bash
   npx heft build --clean --production
   ```

   Check: the build passes, and the output has `[build:bundle-analyzer] Wrote temp/bundle-analyzer/report.html`. The file is another one if `outputFile` is set. If the line says `No report`, it also says why. `runIn` in the options takes `production` (the default), `development`, `all` or `none`.

1. Check that the report has the project's bundles:

   ```bash
   node -p "JSON.parse(/window\.chartData = (.*);$/m.exec(require('fs').readFileSync('temp/bundle-analyzer/report.html', 'utf8'))[1]).map((bundle) => bundle.label + ' ' + bundle.parsedSize)"
   ```

   Check: the list has a file for each name under `bundles` in `config/config.json`, with a size after it that is not `undefined`.

1. Run `npx heft build --clean`. Check: it passes. Without `runIn`, or when it is `production`, the output says `No report: this is a development build`, which is correct.
1. Run the project's own production build, which is usually `npm run build`. Check: it passes.
1. `git status`. Check: it does not list `temp`.
1. Commit `package.json`, the lockfile and `config/heft.json`, and `.gitignore` if you changed it. Push, and open a pull request.

## Undo

1. Remove the change:
   - If it is a commit of its own, revert the commit, and install again with the project's package manager (`npm install`)
   - Otherwise, remove the `bundle-analyzer` task from `config/heft.json`, and run `npm uninstall @andrewconnell/heft-bundle-analyzer-plugin`. Delete `config/heft.json` if you created it and nothing else is in it. The packages in `package.json` stay in the order that npm gave them, which is harmless
1. Delete `temp/bundle-analyzer`, or the file in `outputFile`. Neither a revert nor `heft build --clean` does that.
1. `npx heft build --clean --production`. Check: it passes, there are no `[build:bundle-analyzer]` lines, and the report is not there again.

## Hand back

- The pull request link
- The path of the report, and the bundles in it with their sizes
- Anything you skipped, and why
