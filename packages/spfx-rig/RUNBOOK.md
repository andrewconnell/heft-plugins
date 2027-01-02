# Runbook: move an SPFx project to @andrewconnell/spfx-rig

For AI agents. Follow the steps in order.

## What this does

It changes the rig of the project from Microsoft's to `@andrewconnell/spfx-rig`, which extends it. The build of SPFx stays as it is, and every build also runs Stylelint, the SPFx doctor, version sync and build metrics, with their default options.

It ends with a working build and an open pull request. It does not merge, deploy, or change stylesheets or versions, unless the person asks for that.

## Check first

1. `package.json` lists `@microsoft/spfx-web-build-rig`, and `config/rig.json` names it in `rigPackageName`. If `package.json` does not list it, stop: the project does not build with Heft, and this rig does not work with gulp. If `config/rig.json` already names `@andrewconnell/spfx-rig`, go to step 4 of Steps. If it names any other rig, stop and report it.
1. `node --version` fits `engines` in `package.json`, and is 22.22.2 or later, or 24.15.0 or later.
1. `npx heft build --clean` passes before you change anything. If it fails, stop and report the error.
1. `config/heft.json`: note whether it exists, what it extends, and whether it names one of `@andrewconnell/heft-stylelint-plugin`, `@andrewconnell/heft-spfx-doctor-plugin`, `@andrewconnell/heft-version-sync-plugin` or `@andrewconnell/heft-build-metrics-plugin`. A new SPFx project does not have this file.
1. Note `version` in `package.json` and `solution.version` in `config/package-solution.json`. A new SPFx project has `0.0.1` and `1.0.0.0`, which gives a warning. Any other difference fails the build in step 4: for example `1.2.0` and `1.3.0.0`. `1.2.0` and `1.2.0.0` are the same version.
1. `package.json` lists `typescript` and `eslint` in `devDependencies`, as a new SPFx project does. If one is missing, say so when you hand back: Heft then takes another copy than with Microsoft's rig.

## Ask the person first

- If the versions in step 5 differ, and are not those of a new project: which one is right? Do not change a version without an answer
- If `config/heft.json` exists and extends something else than `@microsoft/spfx-web-build-rig/profiles/default/config/heft.json`: do not go on without an answer
- If step 4 of Steps finds Stylelint errors in the project's stylesheets: fix them, or report them without failing the build (`"failOn": "never"`)? Suggest fixing up to about ten. For more, suggest `"failOn": "never"`, so that the fixes can be a later pull request

## Steps

1. Create a branch.
1. Install the package with the project's package manager. For npm:

   ```bash
   npm install --save-dev @andrewconnell/spfx-rig
   ```

   Do not uninstall `@microsoft/spfx-web-build-rig`.

   Check: `package.json` lists both rigs in `devDependencies`. npm may also sort the other packages in the file, which is harmless.

1. In `config/rig.json`, change the value of `rigPackageName`, and nothing else in the file:

   ```json
   {
     "$schema": "https://developer.microsoft.com/json-schemas/rig-package/rig.schema.json",
     "rigPackageName": "@andrewconnell/spfx-rig"
   }
   ```

   If `config/heft.json` exists, also change its `extends` to `@andrewconnell/spfx-rig/profiles/default/config/heft.json`. If it names one of the four plugins, follow "If the project has a `config/heft.json`" in `README.md`. If the file does not exist, do not create it.

   Check: `git diff config/` shows one changed line in `rig.json`, and the comments in the file are still there.

1. Build:

   ```bash
   npx heft build --clean
   ```

   Check: the build passes, and the output has a line that starts with each of `[check-version:version-sync]`, `[build:stylelint] Stylelint`, `[build:spfx-doctor] Checked` and `[lifecycle:build-metrics-plugin] Recorded this build`. The tasks of SPFx are still there, such as `[build:webpack]`. In a new SPFx project the line of `version-sync` is a warning, and the build passes with `Encountered 1 warning`: leave the versions as they are, unless the person asks.

   If it fails on lines that start with `[build:stylelint]`, or with `[check-version:version-sync]`, the rig works and found a problem: ask the person, as above. Findings of `[build:spfx-doctor]` do not fail the build: list them when you hand back.

1. Prove that it catches a problem. Create `src/_rig-check.scss` with `a { color: #ggg; }`, and run the same build again.

   Check: the build fails, and names `src/_rig-check.scss` and `color-no-invalid-hex`. If the project's own Stylelint config does not turn on that rule, the build passes: say so when you hand back.

1. Delete `src/_rig-check.scss`, and run the build once more. Check: the build passes, with the same lines of the four plugins as in step 4.
1. Run the project's production build, which is usually `npm run build`. Check: it passes, and `sharepoint/solution` has the `.sppkg` file if the script packages the solution.
1. `git status`. Check: it does not list `temp/build-metrics.json`. SPFx projects ignore `temp` in Git. If it is listed, add `temp` to `.gitignore`.
1. Commit `package.json`, the lockfile and `config/rig.json`, and `config/heft.json` if you changed it. Push, and open a pull request.

## Undo

1. Remove the change:
   - If it is a commit of its own, revert the commit, and install again with the project's package manager (`npm install`)
   - Otherwise, set `rigPackageName` in `config/rig.json` back to `@microsoft/spfx-web-build-rig`, set `extends` in `config/heft.json` back if you changed it, and run `npm uninstall @andrewconnell/spfx-rig`
1. Delete `temp/build-metrics.json`, if it is there.
1. `npx heft build --clean`. Check: it passes, and the output has no line of the four plugins.

## Hand back

- The pull request link
- The lines of the four plugins from the last build, and the findings of the SPFx doctor, if any
- The two versions, and what you changed about them, if anything
- Whether the project has a `config/heft.json`, and what you changed in it
- Anything you skipped, and why
