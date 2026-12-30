# Runbook: add @andrewconnell/heft-define-plugin to an SPFx project

For AI agents. Follow the steps in order.

## What this does

It adds a task that puts chosen environment variables in the bundle, as strings that the code can read by name.

It ends with a working build and an open pull request. It adds one file with TypeScript declarations. It does not merge or deploy, and it changes other source files only if the person asks for that.

**Never use it for secrets.** The values are plain text in the public bundle. If a variable that the person names is a password, key, token, client secret or connection string, stop and tell them that. Do not add it.

## Check first

1. `package.json` lists `@microsoft/spfx-web-build-rig`. If it does not, stop: the project does not build with Heft, and this plugin does not work with gulp.
1. `node --version` fits `engines` in `package.json`, and is 22.22.2 or later, or 24.15.0 or later.
1. `npx heft build --clean` passes before you change anything. If it fails, stop and report the error.
1. `config/heft.json`: note whether it exists, and whether it already has a task that uses this package. If it does, check its options and go to step 5.
1. `config/spfx-customize-webpack.js` and `config/webpack-patch.json`: note the names that a `DefinePlugin` or `EnvironmentPlugin` already sets there. This plugin fails the build when a name is set twice. Look for dotenv plugins too, such as `dotenv-webpack`, and any other plugin that puts variables in the bundle, also in `config/heft.json`. This plugin cannot see what they set, and the code can get their value. Note their names from their own settings and files, and never the values.
1. List the names of variables that start with `WEBPACK__` in your environment, and never their values: `node -p "Object.keys(process.env).filter((name) => name.startsWith('WEBPACK__'))"`. The code gets all of them.

## Ask the person first

- Which variables does the code need, and is it certain that none is a secret? There is no default. Suggest names such as `WEBPACK__API_URL`, which need no options
- Must the build fail when one of them is not set? Suggest yes, with `required`. Then every build needs them, also the one on the build server
- Is a file with values for development wanted? Suggest `config/define.env` with `envFile`, committed. The build fails when the file does not exist, so do not ignore it in Git
- If a name is already set by another plugin: remove it there, or use another name? Suggest to remove it there

## Steps

1. Create a branch.
1. Install the package with the project's package manager. For npm:

   ```bash
   npm install --save-dev @andrewconnell/heft-define-plugin
   ```

   Check: `package.json` lists it in `devDependencies`. npm may also sort the other packages in the file, which is harmless.

1. Add the task to `config/heft.json`. If the file exists, add only the `define` entry and keep everything else. If it does not, create it:

   ```json
   {
     "$schema": "https://developer.microsoft.com/json-schemas/heft/v0/heft.schema.json",
     "extends": "@microsoft/spfx-web-build-rig/profiles/default/config/heft.json",
     "phasesByName": {
       "build": {
         "tasksByName": {
           "define": {
             "taskPlugin": {
               "pluginPackage": "@andrewconnell/heft-define-plugin"
             }
           }
         }
       }
     }
   }
   ```

   Then add the options that the person chose next to `pluginPackage`, and leave out the others. Use their names in place of `WEBPACK__API_URL`:

   ```json
   "options": {
     "envFile": "config/define.env",
     "required": ["WEBPACK__API_URL"]
   }
   ```

   If you use `envFile`, create that file with one `NAME=value` line for each variable. Ask the person for the values.

   Check: `config/heft.json` is valid JSON, and every task that was there before is still there.

1. Declare each name in `src/variables.d.ts`, without `import` or `export` in the file. If the project already has a file for global declarations, use that one:

   ```ts
   declare const WEBPACK__API_URL: string;
   ```

   A name in `map` whose variable is not in `required` is `string | undefined`.

1. Build, with the variables set in the environment or in the file:

   ```bash
   npx heft build --clean
   ```

   Check: the build passes, and the output has `[build:define] The code gets` with every name that the person asked for that is in the environment or in an option. Names that only the env file has are counted and not shown: the count must be the number of the other lines in that file that start with the prefix. If there are other names, tell the person which ones, because the code can use them. There is no `Skipped` line, and no `Conflicting values` warning.

   If the build fails with a message that has `heft-define-plugin` in it, the message names the option to correct. "Troubleshooting" in `README.md` has each message.

1. If you set `required`, prove it. An empty variable in the environment wins over the file:

   ```bash
   WEBPACK__API_URL= npx heft build --clean
   ```

   Check: the build fails, and the message names `WEBPACK__API_URL`.

1. The bundle has a value only after the code uses its name. If the person asked you to use a name in the code, do that now, build again, and search for the value in the `.js` files in `dist`. Check: it is there. Otherwise skip this step, and say so in the hand back.
1. Run the project's production build, which is usually `npm run build`, with the same variables set. Check: it passes, and has the same `The code gets` line.
1. `git status`. Commit `package.json`, the lockfile, `config/heft.json`, the declarations and the env file, if you created one. Push, and open a pull request. List in it the variables that the build server must set.

After a change to a variable or to the env file, `heft start` must be stopped and started again. Tell the person.

## Undo

1. Find where the code uses the names, and ask the person what must replace them. Without the plugin, a name that is still in the code fails in the browser with a `ReferenceError`, or fails the build once its declaration is gone.
1. Remove the change:
   - If it is a commit of its own, revert the commit, and install again with the project's package manager (`npm install`)
   - Otherwise, remove the `define` task from `config/heft.json`, and delete that file if you created it and nothing else is in it. Delete the declarations and the env file that you added. Run `npm uninstall @andrewconnell/heft-define-plugin`
1. `npx heft build --clean`. Check: it passes, with no `[build:define]` lines.

## Hand back

- The pull request link
- The names that the code gets, never their values, and which ones are required
- The variables that the build server must set, and that they are public in the bundle
- Anything you skipped, and why
