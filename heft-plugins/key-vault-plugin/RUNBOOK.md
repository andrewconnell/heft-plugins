# Runbook: add @andrewconnell/heft-key-vault-plugin to an SPFx project

For AI agents. Follow the steps in order.

## What this does

It adds a task that reads secrets from Azure Key Vault when a build starts, and sets them as environment variables for that build.

It ends with a working build and an open pull request. It does not merge, deploy, change source files, or create or change anything in Azure.

**You never need the value of a secret.** Do not read one from the vault, print one, ask for one, or print the environment (`env`, `printenv`, `console.log(process.env)`). Never set `AZURE_LOG_LEVEL`: with `info` or `verbose`, Microsoft's sign-in library can print an access token.

## Check first

1. `package.json` lists `@microsoft/spfx-web-build-rig`. If it does not, stop: the project does not build with Heft, and this plugin does not work with gulp.
1. `node --version` fits `engines` in `package.json`, and is 22.22.2 or later, or 24.15.0 or later.
1. `npx heft build --clean` passes before you change anything. If it fails, stop and report the error.
1. `config/heft.json`: note whether it exists, whether it has a `check-env` phase, and whether it already has a task that uses this package. If it does, check its options and go to step 4.
1. Find the variables that the build reads. Search `config/` and the scripts in `package.json` for `process.env`, and look at the names in the pipeline files and in `.env.example`. Do not open `.env` or print it.
1. Find out which of them go into the public bundle: names that start with `WEBPACK__` or are in the options of `@andrewconnell/heft-define-plugin`, and those in a `DefinePlugin` in `config/`. Never load a secret into one of these.

## Ask the person first

- The address of the vault? Never guess it, and never look for it with a sign-in that you find on the computer
- Which variables must come from the vault, and what is the name of the secret for each? Show the names that you found. If a variable goes into the bundle, say that everyone could read it, and leave it out
- Must the vault win over a variable that already has a value (`overwrite`)? Suggest no, the default
- May a build on this computer read these secrets, with the person's own Azure sign-in? The steps need it once. Without a yes, do steps 1 to 3, skip 4 to 7, and say so
- Does every place that builds the project, such as a build server, sign in to Azure with an account that may read the secrets, or set the variables itself? If not, those builds will fail
- Is it fine that the address and the names of the secrets are in the repository? Ask only if the repository is public

The person runs `az login`. Never ask for a password, a key or a token.

## Steps

1. Create a branch.
1. Install the package with the project's package manager. For npm:

   ```bash
   npm install --save-dev @andrewconnell/heft-key-vault-plugin
   ```

   Check: `package.json` lists it in `devDependencies`. npm may also sort the other packages in the file, which is harmless.

1. Add the task to `config/heft.json`, with the person's address and names. If the file exists, add the `key-vault` task to the `check-env` phase, or the whole phase if it is not there, add `"check-env"` to `phaseDependencies` of the `build` phase, and keep everything else. If it does not, create it:

   ```json
   {
     "$schema": "https://developer.microsoft.com/json-schemas/heft/v0/heft.schema.json",
     "extends": "@microsoft/spfx-web-build-rig/profiles/default/config/heft.json",
     "phasesByName": {
       "check-env": {
         "tasksByName": {
           "key-vault": {
             "taskPlugin": {
               "pluginPackage": "@andrewconnell/heft-key-vault-plugin",
               "options": {
                 "vaultUrl": "https://contoso.vault.azure.net",
                 "secrets": {
                   "UPLOAD_TOKEN": "upload-token"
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

   If `check-env` has a task that uses `@andrewconnell/heft-env-validator-plugin`, add `"key-vault"` to the `taskDependencies` of that task.

   Check: the file is valid JSON, and every phase and task that was there before is still there.

1. Load the secrets, without a build:

   ```bash
   npx heft check-env
   ```

   Check: the output has `[check-env:key-vault] Loaded from`, with the right address, and the name of each variable. A name after `Kept the value that is already set` has a value on this computer already, which is fine. If it says `Not signed in to Azure`, ask the person to run `az login`. If the account may not read a secret, or there is no such secret, report the message. Do not change anything in Azure.

1. Build:

   ```bash
   npx heft build --clean
   ```

   Check: it passes, and `---- check-env finished` comes before `---- build started`.

1. Prove that a secret that is not there stops the build. Add `"KEY_VAULT_PROOF": "key-vault-proof-does-not-exist"` to `secrets`, and run the same build again.

   Check: it fails with `does not have the secret "key-vault-proof-does-not-exist"`, and no line starts with `[build:`.

1. Remove `KEY_VAULT_PROOF` from `config/heft.json`. Run the project's production build, which is usually `npm run build`. Check: it passes, and `config/heft.json` does not have `KEY_VAULT_PROOF`.
1. `git status`. Check: it lists `package.json`, the lockfile and `config/heft.json`. If it also lists files that the build made, such as `sharepoint/`, do not commit them.
1. Commit these files. Push, and open a pull request.

## Undo

1. Remove the change:
   - If it is a commit of its own, revert the commit, and install again with the project's package manager (`npm install`)
   - Otherwise, remove the `key-vault` task from `config/heft.json`, and `"key-vault"` from the `taskDependencies` of other tasks. If nothing else is in the `check-env` phase, remove that too, with `"check-env"` in `phaseDependencies`. Run `npm uninstall @andrewconnell/heft-key-vault-plugin`. Delete `config/heft.json` if you created it and nothing else is in it
1. `npx heft build --clean`. Check: it has no `[check-env:key-vault]` lines. It passes if the variables are set in another way, or the build does not need them.

Nothing has to be undone in Azure.

## Hand back

- The pull request link
- The address of the vault, and the names of the variables and secrets. Never a value
- The places that must sign in to Azure, such as a build server, and the role that their account needs: **Key Vault Secrets User**
- Variables that you left out because they go into the public bundle
- Anything you skipped, and why
