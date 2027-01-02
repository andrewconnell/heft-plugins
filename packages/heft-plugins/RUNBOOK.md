# Runbook: add a plugin to an SPFx project with @andrewconnell/heft-plugins

For AI agents. Follow the steps in order.

## What this does

It installs one Heft plugin from `https://heftplugins.andrewconnell.com/` in a SharePoint Framework (SPFx) project and adds it to `config/heft.json`, with one command in place of edits by hand.

It ends with a working build and an open pull request. It does not set the plugin's options, merge or deploy, unless the person asks for that. For a plugin that needs options or sign-in, follow that plugin's own runbook afterwards: `https://heftplugins.andrewconnell.com/plugins/<plugin>/llms.txt`.

## Check first

1. `package.json` lists `@microsoft/spfx-web-build-rig`. If it does not, stop: the project does not build with Heft, and the plugins do not work with gulp.
1. `node --version` fits `engines` in `package.json`, and is 22.22.2 or later, or 24.15.0 or later.
1. `npx heft build --clean` passes before you change anything. If it fails, stop and report the error.
1. The name of the plugin. `npx @andrewconnell/heft-plugins --help` lists the names. If the person's words fit no name, ask.
1. The package manager: `pnpm-lock.yaml` means pnpm, `yarn.lock` means yarn, otherwise npm. The command installs with npm only.
1. `config/heft.json`: note whether it exists. If it does, keep a copy of its text to compare later.

## Ask the person first

The command shows the change and asks before it makes it. You cannot answer its question, so you run it with `--yes`. Ask the person only in these cases:

- The command stops because a task in `config/heft.json` has the name that the plugin needs: rename their task, or leave the plugin out? Do not go on without an answer
- The build in step 4 fails on lines that start with the plugin's name: the plugin works and found problems. Fix them, or change the plugin's options? Its own runbook says what to suggest

## Steps

1. Create a branch.
1. If the project uses pnpm or yarn, install the plugin's package with it first, for example `pnpm add --save-dev @andrewconnell/heft-stylelint-plugin`. The command then leaves the install out. With npm, skip this step.
1. Run the command in the folder of the project, with the plugin's name in place of `stylelint`:

   ```bash
   npx @andrewconnell/heft-plugins add stylelint --yes
   ```

   Check: the exit code is 0, and the output ends with `Added @andrewconnell/heft-…-plugin to config/heft.json.` and two more lines. `package.json` lists the package in `devDependencies`. npm may also sort the other packages in the file, which is harmless. `config/heft.json` loads the package, and every entry and comment that was there before is still there: compare it with the copy from "Check first". The output shows the lines that changed. npm's own lines about vulnerabilities and install scripts are about the project as it was: do not run `npm audit fix`. If the exit code is 1, nothing was changed: the message says what to fix. Fix only what it names, and run the command again.

1. Build:

   ```bash
   npx heft build --clean
   ```

   Check: the build passes, and the output has a line from the plugin. The plugin's page says which one, under "Configure": the command printed its address, `https://heftplugins.andrewconnell.com/plugins/<plugin>/`. If you cannot read the page, look for a line that starts with `[build:<plugin>]`, or with the phase that the command added in place of `build`. A plugin that needs options says so in one line, and the build continues: say that when you hand back.

1. Run the command again, without `--yes`:

   ```bash
   npx @andrewconnell/heft-plugins add stylelint
   ```

   Check: it prints `… is already in package.json and in config/heft.json. Nothing to do.`, and `git status` shows no new change. It asks nothing, because there is nothing to change.

1. Commit `package.json`, the lockfile and `config/heft.json`. Push, and open a pull request.

## Undo

If the change is a commit of its own, revert it and install again. Otherwise:

1. Remove the plugin's entry from `config/heft.json`: its task in `phasesByName`, or its entry in `heftPlugins`. If the command added a phase for it, remove the phase, and its name from every `phaseDependencies`. Delete the file if the command created it and nothing else is in it.
1. `npm uninstall` with the plugin's package.
1. `npx heft build --clean`. Check: it passes, with no lines from the plugin.

## Hand back

- The pull request link
- The plugin that was added, and whether `config/heft.json` was created or changed
- What the plugin reported on the first build, and the options that it still needs
- Anything you skipped, and why
