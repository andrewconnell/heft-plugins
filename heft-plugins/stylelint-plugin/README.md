# @andrewconnell/heft-stylelint-plugin

Checks the stylesheets of a SharePoint Framework project with Stylelint, in every build.

[Documentation](https://heftplugins.andrewconnell.com/plugins/stylelint/) · [Runbook for AI agents](https://heftplugins.andrewconnell.com/plugins/stylelint/llms.txt) · [All plugins](https://heftplugins.andrewconnell.com/)

SharePoint Framework (SPFx) projects lint TypeScript, but not SCSS. This plugin runs [Stylelint](https://stylelint.io/) as a Heft task, and fails the build when it finds an error. It works without any options and collects no data.

## Install

The project must build with Heft, as new projects do from SPFx 1.22 on. A project that builds with gulp cannot use this plugin.

```bash
npm install --save-dev @andrewconnell/heft-stylelint-plugin
```

Stylelint comes with the plugin.

## Configure

Add the task to `config/heft.json`. A new SPFx project does not have this file, so create it:

```json
{
  "$schema": "https://developer.microsoft.com/json-schemas/heft/v0/heft.schema.json",
  "extends": "@microsoft/spfx-web-build-rig/profiles/default/config/heft.json",
  "phasesByName": {
    "build": {
      "tasksByName": {
        "stylelint": {
          "taskPlugin": {
            "pluginPackage": "@andrewconnell/heft-stylelint-plugin"
          }
        }
      }
    }
  }
}
```

If the file exists, add only the `stylelint` task to `phasesByName.build.tasksByName`.

Then run `npx heft build --clean`. The output has a line such as `[build:stylelint] Stylelint 18.3.0: checked 1 file with …`.

The task runs in `heft build`, `heft test` and `heft start`. While `heft start` runs, it checks again when a stylesheet or the Stylelint config changes.

## Options

Options go in `options`, next to `pluginPackage`.

| Option | Type | Default | What it does |
| --- | --- | --- | --- |
| `files` | `string[]` | `["src/**/*.scss"]` | Globs of the stylesheets to check, relative to the project folder. Start a glob with `!` to leave files out |
| `configFile` | `string` | `.stylelintrc` | Path to the Stylelint config, relative to the project folder |
| `failOn` | `"error"`, `"warning"` or `"never"` | `"error"` | What fails the build. `"warning"` fails on errors and warnings. `"never"` reports what Stylelint finds as warnings. A config that Stylelint cannot use always fails the build |

An option with the wrong name or type fails the build.

### Which rules apply

- **The project has a Stylelint config:** the plugin uses it. Without `configFile`, it looks in the project folder for `.stylelintrc`, and for the other names that Stylelint knows, such as `stylelint.config.mjs`
- **The project has none:** the plugin uses the config it bundles, and says so. This is [`stylelint-config-standard-scss`](https://github.com/stylelint-scss/stylelint-config-standard-scss) without the six rules that a new SPFx project breaks, such as the one that rejects `.welcomeImage`

## Examples

Change a rule and keep the rest of the bundled config, in `.stylelintrc`:

```json
{
  "extends": "@andrewconnell/heft-stylelint-plugin/config",
  "rules": {
    "max-nesting-depth": 3
  }
}
```

Use the full standard config. Install it first, with `npm install --save-dev stylelint-config-standard-scss`:

```json
{
  "extends": "stylelint-config-standard-scss"
}
```

Add the plugin to a project with many problems, without breaking its build. In `config/heft.json`:

```json
"taskPlugin": {
  "pluginPackage": "@andrewconnell/heft-stylelint-plugin",
  "options": {
    "files": ["src/**/*.scss", "!src/legacy/**"],
    "failOn": "never"
  }
}
```

## Troubleshooting

- **`No files match "src/**/*.scss". Nothing to check.`** The build passes. Set `files` if your stylesheets are somewhere else.
- **`The "configFile" option is "…", and … is not a file.`** The path starts at the project folder, not at `config/`.
- **`Could not find "…". Do you need to install the package…`** Your Stylelint config extends or uses a package that is not installed in the project. Install it, or extend `@andrewconnell/heft-stylelint-plugin/config`.
- **`Unknown word … (CssSyntaxError)`** Your Stylelint config does not know SCSS, so it stops at a `//` comment. Extend `@andrewconnell/heft-stylelint-plugin/config`, or another config for SCSS.
- **`Stylelint config: Invalid option …`** A rule in your Stylelint config has a value that the rule does not accept.
- **`checked 0 files`** `.stylelintignore`, or `ignoreFiles` in your Stylelint config, leaves out every file.
- **To skip a file or a line,** use a `.stylelintignore` file, or a `stylelint-disable` comment.
- **`heft start` does not notice a change** to a file that your Stylelint config extends, or to a config written in JavaScript. Start it again.

## FAQ

### Does the SharePoint Framework build lint SCSS files?

No. SharePoint Framework (SPFx) projects lint TypeScript, but not SCSS. `@andrewconnell/heft-stylelint-plugin` adds that check: it runs [Stylelint](https://stylelint.io/) as a Heft task in every build, and checks the files that match `src/**/*.scss` unless the `files` option names others.

### Do I need to install Stylelint or write a Stylelint config to lint SCSS in an SPFx project?

No. Stylelint comes with `@andrewconnell/heft-stylelint-plugin`, and the plugin works without any options.

When the project has no Stylelint config, the plugin uses the config it bundles, and says so. That config is [`stylelint-config-standard-scss`](https://github.com/stylelint-scss/stylelint-config-standard-scss) without the six rules that a new SPFx project breaks. When the project has a Stylelint config, the plugin uses it.

### Does a Stylelint error fail the SPFx build?

Yes, by default. `@andrewconnell/heft-stylelint-plugin` fails the build when Stylelint finds an error. Set the `failOn` option to `"warning"` to also fail on warnings, or to `"never"` to report what Stylelint finds as warnings and let the build pass.

A config that Stylelint cannot use always fails the build.

### Does the Stylelint check run in heft start?

Yes. The task of `@andrewconnell/heft-stylelint-plugin` runs in `heft build`, `heft test` and `heft start`. While `heft start` runs, the plugin checks again when a stylesheet or the Stylelint config changes.

### What is the difference between this plugin and the Voitanos Stylelint plugin?

`@andrewconnell/heft-stylelint-plugin` replaces `@voitanos/heft-stylelint-plugin`, which stops at `0.1.0-beta.11`. The old plugin reported everything as a warning, and in this plugin errors fail the build. To keep the old behavior, set `failOn` to `"never"`.

## Move from @voitanos/heft-stylelint-plugin

This package replaces it. The old package stops at `0.1.0-beta.11`.

1. Uninstall `@voitanos/heft-stylelint-plugin`, and install this package.
1. Change `pluginPackage` in `config/heft.json`.
1. If your Stylelint config extends `stylelint-config-standard-scss`, install that package too, or extend `@andrewconnell/heft-stylelint-plugin/config`.

**Errors now fail the build.** The old plugin reported everything as a warning. To keep that, set `failOn` to `"never"`.

## Supported versions

- SPFx 1.22 to 1.24
- Node.js 22.22.2 or later, and 24.15.0 or later. SPFx 1.22 supports Node.js 22 only
