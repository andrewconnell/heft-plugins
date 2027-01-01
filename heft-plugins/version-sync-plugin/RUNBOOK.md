# Runbook: add @andrewconnell/heft-version-sync-plugin to an SPFx project

For AI agents. Follow the steps in order.

## What this does

It adds a check that stops the build when `package.json` and `config/package-solution.json` have different versions. With the option `fix`, builds write the version in place of failing.

It ends with a working build and an open pull request. It does not merge, deploy, create Git tags, or change source files. It changes a version only when the person chooses it.

## Check first

1. `package.json` lists `@microsoft/spfx-web-build-rig`. If it does not, stop: the project does not build with Heft, and this plugin does not work with gulp.
1. `node --version` fits `engines` in `package.json`, and is 22.22.2 or later, or 24.15.0 or later.
1. `npx heft build --clean` passes before you change anything. If it fails, stop and report the error.
1. `config/heft.json`: note whether it exists, and whether it already has a task that uses this package. If it does, check its options and go to step 4.
1. Note the two versions: `version` in `package.json`, and `version` in `solution` in `config/package-solution.json`. Ignore the versions in `features`. They are the same when the first three numbers are equal. A suffix in `package.json`, such as `-beta.1`, does not count.
1. `git tag --merged HEAD`: note whether the project has tags such as `v1.2.3`.

## Ask the person first

- If the versions differ, which one is right? Suggest the one in `config/package-solution.json`, because the app catalog has it and an update there needs a higher version. `0.0.1` and `1.0.0.0` are what the SPFx generator writes: suggest `1.0.0` in `package.json`. If they want to leave those two, the plugin only warns
- Should a build fail when the versions differ, or write the version (`"fix": true`)? Suggest to fail, which is the default. With `fix`, a build changes files that must then be committed, and it can lower a version, with only a warning
- Where does the version come from? Suggest `package.json`, which is the default. Offer `"source": "git-tag"` only if the project has version tags. Every place that builds the project then needs Git and the tags, such as `fetch-depth: 0` in GitHub Actions

## Steps

1. Create a branch.
1. Install the package with the project's package manager. For npm:

   ```bash
   npm install --save-dev @andrewconnell/heft-version-sync-plugin
   ```

   Check: `package.json` lists it in `devDependencies`. npm may also sort the other packages in the file, which is harmless.

1. Add the phase to `config/heft.json`. If the file exists, add the `check-version` phase, add `"check-version"` to `phaseDependencies` of the `build` and `package-solution` phases, and keep everything else. If it does not, create it:

   ```json
   {
     "$schema": "https://developer.microsoft.com/json-schemas/heft/v0/heft.schema.json",
     "extends": "@microsoft/spfx-web-build-rig/profiles/default/config/heft.json",
     "phasesByName": {
       "check-version": {
         "tasksByName": {
           "version-sync": {
             "taskPlugin": {
               "pluginPackage": "@andrewconnell/heft-version-sync-plugin"
             }
           }
         }
       },
       "build": {
         "phaseDependencies": ["check-version"]
       },
       "package-solution": {
         "phaseDependencies": ["check-version"]
       }
     }
   }
   ```

   For the choices that are not the default, add `"options": { "fix": true }`, `"options": { "source": "git-tag" }` or both next to `pluginPackage`.

   Check: the file is valid JSON, and every phase and task that was there before is still there.

1. If the person chose a version, set it. In `package.json`, with npm, this also updates the lockfile and creates no tag:

   ```bash
   npm version 1.0.0 --no-git-tag-version
   ```

   In `config/package-solution.json`, edit `version` in `solution`. It has four numbers, such as `1.0.0.0`.

   Check: `git diff` shows only the versions that you meant to change, and what the steps before changed.

1. Run only the check:

   ```bash
   npx heft check-version
   ```

   Check: the output has `[check-version:version-sync] The versions match: …`. With `fix`, it can have `Changed "…" in …`: run it again, and it says that they match. If it has a warning with `"fix" lowered`, undo the change to that file, and ask the person which version is right. If it has a warning that the clone is shallow, run `git fetch --unshallow --tags`, undo what the run changed, and run it again. If the person left the versions of a new project, it has a warning that starts with `The versions are those of a new SPFx project`. If it fails, the message says what to set: ask the person, as above.

1. Prove that a difference stops the build. Skip this step if `fix` is on. Change `version` in `solution` in `config/package-solution.json` to `999.0.0.0`, and build:

   ```bash
   npx heft build --clean
   ```

   Check: it fails with `"solution.version" in config/package-solution.json is "999.0.0.0"`, and no line starts with `[build:`.

   Then put the version back as it was before this step. Check: `git diff config/package-solution.json` does not have `999.0.0.0`.

1. Run the project's production build, which is usually `npm run build`. Check: it passes, and a line that starts with `[check-version:version-sync]` comes before `---- build started`, and another one before `---- package-solution started`.
1. `git status`. Check: it lists only `package.json`, the lockfile, `config/heft.json`, and `config/package-solution.json` if its version changed.
1. Commit these files. Push, and open a pull request.

## Undo

1. Remove the change:
   - If it is a commit of its own, revert the commit, and install again with the project's package manager (`npm install`)
   - Otherwise, remove the `check-version` phase and each `"check-version"` in `phaseDependencies` from `config/heft.json`, and run `npm uninstall @andrewconnell/heft-version-sync-plugin`. Delete `config/heft.json` if you created it and nothing else is in it. Ask the person before you change a version back
1. `npx heft build --clean`. Check: it passes, with no `[check-version:version-sync]` lines.

## Hand back

- The pull request link
- Both versions, before and after
- The options that you set, and with `git-tag`, the places that build the project and must fetch the tags
- Anything you skipped, and why
