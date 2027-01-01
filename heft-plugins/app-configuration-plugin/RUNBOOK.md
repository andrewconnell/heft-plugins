# Runbook: add @andrewconnell/heft-app-configuration-plugin to an SPFx project

For AI agents. Follow the steps in order.

## What this does

It adds a task that reads settings from Azure App Configuration when a build starts, and sets them as environment variables for that build.

It ends with a working build and an open pull request. It does not merge, deploy, change source files, or create or change anything in Azure.

**You never need the value of a setting.** It can be private. Do not read one from the store, print one, ask for one, or print the environment (`env`, `printenv`, `console.log(process.env)`). Never set `AZURE_LOG_LEVEL`: with `info` or `verbose`, Microsoft's sign-in library can print an access token.

## Check first

1. `package.json` lists `@microsoft/spfx-web-build-rig`. If it does not, stop: the project does not build with Heft, and this plugin does not work with gulp.
1. `node --version` fits `engines` in `package.json`, and is 22.22.2 or later, or 24.15.0 or later.
1. `npx heft build --clean` passes before you change anything. If it fails, stop and report the error.
1. `config/heft.json`: note whether it exists, whether it has a `check-env` phase and which tasks are in it, and whether it already has a task that uses this package. If it does, check its options and go to step 4.
1. Find the variables that the build reads. Search `config/` and the scripts in `package.json` for `process.env`, and look at the names in the pipeline files and in `.env.example`. Do not open `.env` or print it.
1. Find out which of them go into the public bundle: names that start with `WEBPACK__` or are in the options of `@andrewconnell/heft-define-plugin`, and those in a `DefinePlugin` in `config/`. Everyone can read these, so the person must agree to each.

## Ask the person first

- The endpoint of the store? It is an address, such as `https://contoso.azconfig.io`. Never take a connection string: if you get one, do not write it anywhere, and say that it holds a key. Never guess the address, and never look for it with a sign-in that you find on the computer
- Which variables must come from the store, and what is the key of the setting for each? Show the names that you found. For each one that goes into the bundle, ask whether everyone may know its value, and leave it out if not
- Which label do the settings have? All settings of one task have the same label. Without the option, the plugin reads only settings that have no label
- Is one of them a reference to Key Vault or a feature flag? The plugin does not load these. `@andrewconnell/heft-key-vault-plugin` loads secrets
- Must the store win over a variable that already has a value (`overwrite`)? Suggest no, the default
- May a build on this computer read these settings, with the person's own Azure sign-in? The steps need it once. Without a yes, do steps 1 to 3, skip 4 to 7, and say so
- Does every place that builds the project, such as a build server, sign in to Azure with an account that may read the settings, or set the variables itself? If not, those builds will fail
- Is it fine that the address, the keys and the label are in the repository? Ask only if the repository is public

The person runs `az login`. Never ask for a password, a key or a token.

## Steps

1. Create a branch.
1. Install the package with the project's package manager. For npm:

   ```bash
   npm install --save-dev @andrewconnell/heft-app-configuration-plugin
   ```

   Check: `package.json` lists it in `devDependencies`. npm may also sort the other packages in the file, which is harmless.

1. Add the task to `config/heft.json`, with the person's address and keys, and `"label"` in `options` if the settings have one. If the file exists, add the `app-configuration` task to the `check-env` phase, or the whole phase if it is not there, add `"check-env"` to `phaseDependencies` of the `build` phase, and keep everything else. If it does not, create it:

   ```json
   {
     "$schema": "https://developer.microsoft.com/json-schemas/heft/v0/heft.schema.json",
     "extends": "@microsoft/spfx-web-build-rig/profiles/default/config/heft.json",
     "phasesByName": {
       "check-env": {
         "tasksByName": {
           "app-configuration": {
             "taskPlugin": {
               "pluginPackage": "@andrewconnell/heft-app-configuration-plugin",
               "options": {
                 "endpoint": "https://contoso.azconfig.io",
                 "settings": {
                   "API_URL": "Api:Url"
                 }
               }
             }
           }
         }
       },
       "build": {
         "phaseDependencies": ["check-env"]
       }
     }
   }
   ```

   If `check-env` has a task that uses `@andrewconnell/heft-env-validator-plugin`, add `"app-configuration"` to the `taskDependencies` of that task, and keep what is there. If it has a task that uses `@andrewconnell/heft-key-vault-plugin`, no order is needed, but no variable may be in both.

   Check: the file is valid JSON, and every phase and task that was there before is still there.

1. Load the settings, without a build:

   ```bash
   npx heft check-env
   ```

   Check: the output has `[check-env:app-configuration] Loaded from`, with the right address, and the name of each variable. A name after `Kept the value that is already set` has a value on this computer already, which is fine. If it says `Not signed in to Azure`, ask the person to run `az login`. If the account may not read a setting, or there is no such setting with this label, report the message. Do not change anything in Azure.

1. Build:

   ```bash
   npx heft build --clean
   ```

   Check: it passes, and `---- check-env finished` comes before `---- build started`.

1. Prove that a setting that is not there stops the build. Add `"APP_CONFIGURATION_PROOF": "app-configuration-proof-does-not-exist"` to `settings`, and run the same build again.

   Check: it fails with `does not have the setting "app-configuration-proof-does-not-exist"`, and no line starts with `[build:`.

1. Remove `APP_CONFIGURATION_PROOF` from `config/heft.json`. Run the project's production build, which is usually `npm run build`. Check: it passes, and `config/heft.json` does not have `APP_CONFIGURATION_PROOF`.
1. `git status`. Check: it lists `package.json`, the lockfile and `config/heft.json`. If it also lists files that the build made, such as `sharepoint/`, do not commit them.
1. Commit these files. Push, and open a pull request.

## Undo

1. Remove the change:
   - If it is a commit of its own, revert the commit, and install again with the project's package manager (`npm install`)
   - Otherwise, remove the `app-configuration` task from `config/heft.json`, and `"app-configuration"` from the `taskDependencies` of other tasks. If nothing else is in the `check-env` phase, remove that too, with `"check-env"` in `phaseDependencies`. Run `npm uninstall @andrewconnell/heft-app-configuration-plugin`. Delete `config/heft.json` if you created it and nothing else is in it
1. `npx heft build --clean`. Check: it has no `[check-env:app-configuration]` lines. It passes if the variables are set in another way, or the build does not need them.

Nothing has to be undone in Azure.

## Hand back

- The pull request link
- The address of the store, the label, and the names of the variables and settings. Never a value
- The places that must sign in to Azure, such as a build server, and the role that their account needs: **App Configuration Data Reader**
- Variables that go into the public bundle, and those that you left out because of that
- Anything you skipped, and why
