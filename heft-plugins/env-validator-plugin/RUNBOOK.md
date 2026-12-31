# Runbook: add @andrewconnell/heft-env-validator-plugin to an SPFx project

For AI agents. Follow the steps in order.

## What this does

It adds a check of the environment variables that runs before every build, and a schema that lists them.

It ends with a working build and an open pull request. It does not merge, deploy, change source files, or set variables. The plugin does not load `.env` into the build.

## Check first

1. `package.json` lists `@microsoft/spfx-web-build-rig`. If it does not, stop: the project does not build with Heft, and this plugin does not work with gulp.
1. `node --version` fits `engines` in `package.json`, and is 22.22.2 or later, or 24.15.0 or later.
1. `npx heft build --clean` passes before you change anything. If it fails, stop and report the error.
1. `config/heft.json`: note whether it exists, and whether it already has a task that uses this package. If it does, check its options and go to step 4.
1. Find the variables that the build uses. Search `config/` and the scripts in `package.json` for `process.env`, and look at the names in the pipeline files and in `.env.example`. Do not open `.env`, print it, or list the names in it: in a broken line, a part of a secret can look like a name.
1. If there is a `.env`, check which of the names that you found are in it. Put them in the first line. This prints only the names that you give it:

   ```bash
   for name in API_URL API_TIMEOUT; do
     if grep -qE "^[[:space:]]*(export[[:space:]]+)?${name}[[:space:]]*=" .env; then echo "${name}: in .env"; else echo "${name}: not in .env"; fi
   done
   ```

1. If there is a `.env`, `git check-ignore .env` prints its name. If it prints nothing, tell the person: the file can hold secrets, and Git does not ignore it.

## Ask the person first

- Which variables are required, and which are optional? Show the names that you found, and suggest as required those that the build cannot do without. If there is a `.env`, ask whether it has others that the build needs, and let the person name them. If you found none, ask whether they want the plugin without a schema. It then checks nothing, and says so in each build
- Does every place that builds the project, such as a build server, set the required variables? If not, those builds will fail
- Write `.env.example` (`"writeExample": true`)? Suggest yes if the project uses a `.env`

## Steps

1. Create a branch.
1. Install the package with the project's package manager. For npm:

   ```bash
   npm install --save-dev @andrewconnell/heft-env-validator-plugin
   ```

   Check: `package.json` lists it in `devDependencies`. npm may also sort the other packages in the file, which is harmless.

1. Add the phase to `config/heft.json`. If the file exists, add the `check-env` phase, add `"check-env"` to `phaseDependencies` of the `build` phase, and keep everything else. If it does not, create it:

   ```json
   {
     "$schema": "https://developer.microsoft.com/json-schemas/heft/v0/heft.schema.json",
     "extends": "@microsoft/spfx-web-build-rig/profiles/default/config/heft.json",
     "phasesByName": {
       "check-env": {
         "tasksByName": {
           "env-validator": {
             "taskPlugin": {
               "pluginPackage": "@andrewconnell/heft-env-validator-plugin"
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

   For `.env.example`, add `"options": { "writeExample": true }` next to `pluginPackage`.

   Check: the file is valid JSON, and every phase and task that was there before is still there.

1. Create `env.schema.json` next to `package.json`, with the variables that the person confirmed. If it exists, keep it. Never put a value of a variable in it. For example:

   ```json
   {
     "$schema": "http://json-schema.org/draft-07/schema#",
     "type": "object",
     "properties": {
       "API_URL": { "description": "Address of the API.", "type": "string", "format": "uri" }
     },
     "required": ["API_URL"]
   }
   ```

   Start with `type` and `description`. Add a rule such as `pattern` only if the person confirms it. "What a schema can do" in `README.md` has the rules.

1. Run only the check:

   ```bash
   npx heft check-env
   ```

   Check: the output has a line such as `[check-env:env-validator] Checked 1 variable with env.schema.json, …`. If a variable is missing or wrong, the plugin works: ask the person to set it. Do not invent a value, and do not make the variable optional to pass.

1. Build:

   ```bash
   npx heft build --clean
   ```

   Check: it passes, and `---- check-env finished` comes before `---- build started`.

1. Prove that a missing variable stops the build. Add `"ENV_VALIDATOR_PROOF"` to `required` in `env.schema.json`, and run the same build again.

   Check: it fails with `ENV_VALIDATOR_PROOF is missing`, and no line starts with `[build:`.

1. Remove `"ENV_VALIDATOR_PROOF"` from `env.schema.json`, and also from `.env.example` with the comment above it, if it is there. Run the project's production build, which is usually `npm run build`. Check: it passes, and neither `env.schema.json` nor `.env.example` has `ENV_VALIDATOR_PROOF`.
1. `git status`. Check: it does not list `.env`.
1. Commit `package.json`, the lockfile, `config/heft.json`, `env.schema.json`, and `.env.example` if it was written. Push, and open a pull request.

## Undo

1. Remove the change:
   - If it is a commit of its own, revert the commit, and install again with the project's package manager (`npm install`)
   - Otherwise, remove the `check-env` phase and `"check-env"` in `phaseDependencies` from `config/heft.json`, and run `npm uninstall @andrewconnell/heft-env-validator-plugin`. Delete `config/heft.json`, `env.schema.json` and `.env.example` if you created them and nothing else is in them
1. `npx heft build --clean`. Check: it passes, with no `[check-env:env-validator]` lines.

## Hand back

- The pull request link
- The names of the variables in the schema, and which are required. Never their values
- The places that must set them, such as a build server
- Anything you skipped, and why
