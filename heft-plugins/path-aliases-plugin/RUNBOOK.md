# Runbook: add @andrewconnell/heft-path-aliases-plugin to an SPFx project

For AI agents. Follow the steps in order.

## What this does

It adds a task that makes the `paths` of `tsconfig.json` work in the webpack bundle, and a line in the Jest config that makes them work in tests.

It ends with a working build and an open pull request. It does not merge or deploy. It does not change imports in the code, unless the person asks for that.

## Check first

1. `package.json` lists `@microsoft/spfx-web-build-rig`. If it does not, stop: the project does not build with Heft, and this plugin does not work with gulp.
1. `node --version` fits `engines` in `package.json`, and is 22.22.2 or later, or 24.15.0 or later.
1. `npx heft build --clean`. If it fails only with `Can't resolve '…'` or `TS2307` for imports that use an alias, go on: that is what this runbook corrects. If it fails for another reason, stop and report the error.
1. `tsconfig.json`, and each file that it extends in the project: note `baseUrl` and `paths`. For each alias, check that its folder or file exists.
1. `config/heft.json`: note whether it exists, and whether it already has a task that uses this package. If it does, check its options and go to step 4.
1. `config/spfx-customize-webpack.js`, `config/webpack-patch.json` and the files that it names: note aliases in `resolve.alias`. They win over `tsconfig.json`.
1. `config/jest.config.json`: note whether it exists, and its `extends`, `resolver` and `moduleNameMapper`. Note whether `src` has files that end in `.test.ts` or `.test.tsx`.

## Ask the person first

- If there are no `paths`: which aliases do they want? Suggest one, `@/*` for everything in `src`
- If an alias points to a folder or file that does not exist: correct it or remove it? The build fails until it is solved
- If the webpack files of the project have the same aliases: remove them there? Suggest yes. Both work together
- If the Jest config has a `resolver` that is not from this package: keep it? Suggest yes, and repeat the aliases in `moduleNameMapper`

## Steps

1. Create a branch.
1. Install the package with the project's package manager. For npm:

   ```bash
   npm install --save-dev @andrewconnell/heft-path-aliases-plugin
   ```

   Check: `package.json` lists it in `devDependencies`. npm may also sort the other packages in the file, which is harmless.

1. Add the task to `config/heft.json`. If the file exists, add only the `path-aliases` entry and keep everything else. If it does not, create it:

   ```json
   {
     "$schema": "https://developer.microsoft.com/json-schemas/heft/v0/heft.schema.json",
     "extends": "@microsoft/spfx-web-build-rig/profiles/default/config/heft.json",
     "phasesByName": {
       "build": {
         "tasksByName": {
           "path-aliases": {
             "taskPlugin": {
               "pluginPackage": "@andrewconnell/heft-path-aliases-plugin"
             }
           }
         }
       }
     }
   }
   ```

   Check: `config/heft.json` is valid JSON, and every task that was there before is still there.

1. Make the changes to `paths` in `tsconfig.json` that the person chose, and keep `extends` and the other settings. Paths point to `src`, never to `lib`. They start at `baseUrl` if it is set, and otherwise at the file that has `paths`. An alias for everything in `src`, without `baseUrl`:

   ```json
   "compilerOptions": {
     "paths": {
       "@/*": ["./src/*", "./temp/sass-ts/*"]
     }
   }
   ```

   If code imports styles through an alias, that alias needs the second path, in `temp/sass-ts`. For `import` of images in SPFx 1.24, add `temp/static-asset-ts` in the same way. "Styles and images" in `README.md` has the details, also for SPFx 1.22.

   Check: each folder in `src` that an alias names exists.

1. Set up Jest. If `config/jest.config.json` exists, add only the `resolver` line and keep everything else. If it does not, create it:

   ```json
   {
     "extends": "@microsoft/spfx-web-build-rig/profiles/default/config/jest.config.json",
     "resolver": "@andrewconnell/heft-path-aliases-plugin/jest-resolver"
   }
   ```

   If the person keeps another resolver, add `moduleNameMapper` instead, as in "Jest" in `README.md`.

   Check: the file is valid JSON, and `extends` did not change.

1. Build:

   ```bash
   npx heft build --clean
   ```

   Check: the build passes, and the output has `[build:path-aliases] Found` with every alias. A `Skipped` line names a path that does not exist: correct it, or tell the person.

   If the build fails, "Troubleshooting" in `README.md` has each message.

1. Prove it with an import. If the code already imports through an alias, the build that passed is the proof. Otherwise, change one relative import in a file that is in a bundle to an alias, build again, and check that it passes. Then put the import back, unless the person wants to keep it.
1. Run `npx heft test --clean`. Check: it passes. If the project has a test that reaches an import with an alias, its line starts with `[test:jest] PASS`. If there are no tests, say so in the hand back.
1. Run the project's production build, which is usually `npm run build`. Check: it passes.
1. `git status`. Commit `package.json`, the lockfile, `config/heft.json`, `config/jest.config.json`, `tsconfig.json` if you changed it, and the webpack files if you removed aliases. Do not commit `temp`. Push, and open a pull request.

After a change to `paths`, `heft start` must be stopped and started again. Tell the person.

## Undo

1. Find the imports that use an alias. Without the plugin, each one fails the build. Ask the person whether to change them to relative imports, or to put the aliases back in the webpack files.
1. Remove the change:
   - If it is a commit of its own, revert the commit, and install again with the project's package manager (`npm install`)
   - Otherwise, remove the `path-aliases` task from `config/heft.json` and the `resolver` line from `config/jest.config.json`. Delete each of these files if you created it and nothing else is in it. Undo your changes to `tsconfig.json` and the webpack files. Run `npm uninstall @andrewconnell/heft-path-aliases-plugin`
1. `npx heft test --clean`. Check: it passes, with no `[build:path-aliases]` lines.

## Hand back

- The pull request link
- The aliases that work, and which ones you corrected, added or removed
- Whether a test proved the aliases in Jest
- Anything you skipped, and why
