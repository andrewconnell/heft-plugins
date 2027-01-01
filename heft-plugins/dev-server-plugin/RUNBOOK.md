# Runbook: add @andrewconnell/heft-dev-server-plugin to an SPFx project

For AI agents. Follow the steps in order.

## What this does

It adds a task that sets the port of the dev server in `heft start`, or settings of the script that the dev server adds to the bundles.

It ends with a working build and an open pull request. It does not merge, deploy, or change source files. It never installs or trusts a certificate.

## Check first

1. `package.json` lists `@microsoft/spfx-web-build-rig`. If it does not, stop: the project does not build with Heft, and this plugin does not work with gulp.
1. `node --version` fits `engines` in `package.json`, and is 22.22.2 or later, or 24.15.0 or later.
1. `npx heft build --clean` passes before you change anything. If it fails, stop and report the error.
1. `config/heft.json`: note whether it exists, and whether it already has a task that uses this package. If it does, check its options and go to step 4.
1. `config/serve.json`: note `port`, which is 4321 when it is not there.
1. `config/spfx-customize-webpack.js` and `config/webpack-patch.json`: note whether one of them sets `devServer`. They run after this plugin. A port there that differs from the `port` option stops `heft start`.
1. `config/serve.json` has `"https": true`, as new projects do. If not, tell the person: SPFx then writes `http` in the address of the debug page, and the dev server uses `https`.
1. Know this about the development certificate: a plain `heft start` checks it, and when it is missing, expired, not trusted or not valid for another reason, removes the old one and makes the operating system trust a new one. That is for the person to do. So never run `heft start` without the variable in step 5, and never run `heft trust-dev-cert` or `heft untrust-dev-cert`.

## Ask the person first

- Which port? There is no default. Suggest 4400, or another one above 1023 that no other project of theirs uses
- Is `port` in `config/serve.json` set to something else than 4321? Then ask which of the two to keep. The plugin's option wins. Suggest to set `config/serve.json` to the same number, because `heft build` uses that one
- Do they want other client settings, such as less output in the browser console? Suggest none

## Steps

1. Create a branch.
1. Install the package with the project's package manager. For npm:

   ```bash
   npm install --save-dev @andrewconnell/heft-dev-server-plugin
   ```

   Check: `package.json` lists it in `devDependencies`. npm may also sort the other packages in the file, which is harmless.

1. Add the task to `config/heft.json`. If the file exists, add only the `dev-server` entry and keep everything else. If it does not, create it:

   ```json
   {
     "$schema": "https://developer.microsoft.com/json-schemas/heft/v0/heft.schema.json",
     "extends": "@microsoft/spfx-web-build-rig/profiles/default/config/heft.json",
     "phasesByName": {
       "build": {
         "tasksByName": {
           "dev-server": {
             "taskPlugin": {
               "pluginPackage": "@andrewconnell/heft-dev-server-plugin",
               "options": {
                 "port": 4400
               }
             }
           }
         }
       }
     }
   }
   ```

   Use the port that the person chose. If they want client settings, add `client` next to `port`. "Options" in `README.md` has each setting.

   Check: `config/heft.json` is valid JSON, and every task that was there before is still there.

1. Build:

   ```bash
   npx heft build --clean --verbose
   ```

   Check: the build passes, and the output has `[build:dev-server] Nothing to do: this plugin changes only "heft start".` That is right: it shows that Heft loads the plugin and accepts the options.

1. Start the dev server without a browser, and with a variable that stops Heft from changing certificates. This command does not end, so run it in the background and keep its process id:

   ```bash
   RUSHSTACK_DISABLE_DEV_CERT_GENERATION=1 npx heft start --clean --nobrowser
   ```

   In PowerShell:

   ```powershell
   $env:RUSHSTACK_DISABLE_DEV_CERT_GENERATION = '1'; npx heft start --clean --nobrowser
   ```

   Wait until the output has `Waiting for changes`, which is less than a minute in a small project.

   If the output has an error about the development certificate, such as `No development certificate found` or `The existing development certificate …`, the dev server did not start, and Heft still waits. Stop the process that you started. Give the whole error to the person, and ask them to run `npx heft trust-dev-cert` themselves. Do not try another way, and do not run the command without the variable. If they cannot do it now, go to the next step, and say so in the hand back.

   A line that says `disabling certificate generation` is not an error.

   Check: the output has `[build:dev-server] The dev server uses port` with the port. The query string that it shows, after `debugManifestsFile=`, has the port too. Then ask for the debug manifests, with the port in place of 4400:

   ```bash
   curl --insecure --silent --output /dev/null --write-out "%{http_code}\n" https://localhost:4400/temp/build/manifests.js
   ```

   Check: it prints `200`. Then stop the process that you started, and only that one.

   If `heft start` ends with a message that the port is in use, do not stop the other program. Ask the person for another port.

1. Run the project's production build, which is usually `npm run build`. Check: it passes.
1. `git status`. Commit `package.json`, the lockfile, `config/heft.json`, and `config/serve.json` if you changed it. Push, and open a pull request.

Tell the person to open their test page with the query string that `heft start` shows. A bookmark or a saved address still has the old port in it.

## Undo

If the change is a commit of its own, revert the commit, and install again with the project's package manager (`npm install`). Otherwise:

1. Remove the `dev-server` task from `config/heft.json`. Delete the file if you created it and nothing else is in it. Put back `port` in `config/serve.json` if you changed it.
1. `npm uninstall @andrewconnell/heft-dev-server-plugin`
1. `npx heft build --clean --verbose`. Check: it passes, with no `[build:dev-server]` lines.

## Hand back

- The pull request link
- The port, and the client settings that you set
- Whether you ran `heft start`, and that nobody has opened the page in a browser yet
- Anything you skipped, and why
