# @andrewconnell/spfx-rig

Microsoft's SharePoint Framework rig, with Stylelint, the SPFx doctor, version sync and build metrics already in the build.

[Documentation](https://heftplugins.andrewconnell.com/plugins/spfx-rig/) · [Runbook for AI agents](https://heftplugins.andrewconnell.com/plugins/spfx-rig/llms.txt) · [All plugins](https://heftplugins.andrewconnell.com/)

A SharePoint Framework (SPFx) project takes its build from a rig: `config/rig.json` names `@microsoft/spfx-web-build-rig`. This rig extends that one, so the build of SPFx stays as it is, and adds four plugins with their default options. You change one line in `config/rig.json`, and write no `config/heft.json`.

| Plugin | What it does with no options | Fails the build |
| --- | --- | --- |
| [Stylelint](https://heftplugins.andrewconnell.com/plugins/stylelint/) | Checks `src/**/*.scss`, with its own config if the project has none | On a Stylelint error |
| [SPFx doctor](https://heftplugins.andrewconnell.com/plugins/spfx-doctor/) | Reports common package, bundle and Sass problems | Never |
| [Version sync](https://heftplugins.andrewconnell.com/plugins/version-sync/) | Checks that `package.json` and `config/package-solution.json` have the same version, before the build | When they differ. The versions of a new SPFx project only give a warning |
| [Build metrics](https://heftplugins.andrewconnell.com/plugins/build-metrics/) | Records the duration and result of each build in `temp/build-metrics.json` | Never |

It is not a Heft plugin, has no code of its own, and collects no data. Build metrics stay in a file on your computer.

## Install

The project must build with Heft, as new projects do from SPFx 1.22 on. A project that builds with gulp cannot use this rig.

```bash
npm install --save-dev @andrewconnell/spfx-rig
```

The four plugins come with the rig. Do not uninstall `@microsoft/spfx-web-build-rig`: this rig extends it, and `tsconfig.json`, `config/sass.json` and `config/typescript.json` in the project name it.

## Configure

Change `rigPackageName` in `config/rig.json`:

```json
{
  "$schema": "https://developer.microsoft.com/json-schemas/rig-package/rig.schema.json",
  "rigPackageName": "@andrewconnell/spfx-rig"
}
```

Then run `npx heft build --clean`. The output has these lines, among those of SPFx:

```text
[check-version:version-sync] Warning: The versions are those of a new SPFx project, and they differ: …
[build:spfx-doctor] Checked the packages and 1 Sass file: no findings
[build:stylelint] Stylelint 18.3.0: checked 1 file with the bundled config, because the project has no Stylelint config
[build:spfx-doctor] Checked 1 bundle: no findings
[lifecycle:build-metrics-plugin] Recorded this build in temp/build-metrics.json: success, 2.7 s
```

The warning about the versions is for a new project only, and goes away when `package.json` and `config/package-solution.json` have the same version.

The plugins run in `heft build`, `heft test` and `heft start`, in development and production builds. The version check also runs before `heft package-solution`. While `heft start` runs, each plugin does what its own page says: Stylelint checks again when a stylesheet changes, and build metrics records nothing.

### If the project has a `config/heft.json`

Heft then reads that file and not the rig's. Change its `extends` to this rig, and the project keeps what the file adds:

```json
{
  "$schema": "https://developer.microsoft.com/json-schemas/heft/v0/heft.schema.json",
  "extends": "@andrewconnell/spfx-rig/profiles/default/config/heft.json"
}
```

If the file already adds one of the four plugins, remove `pluginPackage` from that entry and keep its `options`, as in "Set an option of a plugin". For build metrics, which is in `heftPlugins`, see "Set an option of build metrics". A plugin that is in both files under another task name runs twice.

## Options

The rig has no options. Each plugin runs with its defaults, and the pages of the plugins list their options:

| Plugin | Where it is in `heft.json` | Options |
| --- | --- | --- |
| `@andrewconnell/heft-stylelint-plugin` | Task `stylelint` in the phase `build` | [Stylelint options](https://heftplugins.andrewconnell.com/plugins/stylelint/#options) |
| `@andrewconnell/heft-spfx-doctor-plugin` | Task `spfx-doctor` in the phase `build` | [SPFx doctor options](https://heftplugins.andrewconnell.com/plugins/spfx-doctor/#options) |
| `@andrewconnell/heft-version-sync-plugin` | Task `version-sync` in the phase `check-version`, which `build` and `package-solution` depend on | [Version sync options](https://heftplugins.andrewconnell.com/plugins/version-sync/#options) |
| `@andrewconnell/heft-build-metrics-plugin` | `heftPlugins` | [Build metrics options](https://heftplugins.andrewconnell.com/plugins/build-metrics/#options) |

To set an option, or to turn a plugin off, create `config/heft.json` in the project. See the examples.

## Examples

### Set an option of a plugin

Create `config/heft.json`. It extends the rig's file and names only the option. Here Stylelint reports errors as warnings:

```json
{
  "$schema": "https://developer.microsoft.com/json-schemas/heft/v0/heft.schema.json",
  "extends": "@andrewconnell/spfx-rig/profiles/default/config/heft.json",
  "phasesByName": {
    "build": {
      "tasksByName": {
        "stylelint": {
          "taskPlugin": {
            "options": {
              "failOn": "never"
            }
          }
        }
      }
    }
  }
}
```

An option with a wrong name or value fails the build, and the message names the option.

### Set an option of build metrics

Heft adds the `heftPlugins` of a project to those of the rig, so a second entry would load the plugin twice. Replace the list:

```json
{
  "$schema": "https://developer.microsoft.com/json-schemas/heft/v0/heft.schema.json",
  "extends": "@andrewconnell/spfx-rig/profiles/default/config/heft.json",
  "$heftPlugins.inheritanceType": "replace",
  "heftPlugins": [
    {
      "pluginPackage": "@andrewconnell/heft-build-metrics-plugin",
      "options": {
        "outputFile": "temp/metrics.json"
      }
    }
  ]
}
```

With pnpm, also add `@andrewconnell/heft-build-metrics-plugin` to the project's `devDependencies`, because this file is in the project and names the package.

### Turn a plugin off

Set its task to `null`. For build metrics, replace `heftPlugins` with an empty list:

```json
{
  "$schema": "https://developer.microsoft.com/json-schemas/heft/v0/heft.schema.json",
  "extends": "@andrewconnell/spfx-rig/profiles/default/config/heft.json",
  "$heftPlugins.inheritanceType": "replace",
  "heftPlugins": [],
  "phasesByName": {
    "check-version": {
      "tasksByName": {
        "version-sync": null
      }
    },
    "build": {
      "tasksByName": {
        "stylelint": null,
        "spfx-doctor": null
      }
    }
  }
}
```

Keep only the lines of the plugins that you turn off.

### Add your own Stylelint rules

Nothing changes in `heft.json`. Add a `.stylelintrc.json` to the project, as the [Stylelint plugin](https://heftplugins.andrewconnell.com/plugins/stylelint/) describes, and the plugin uses it in place of its own config.

## Troubleshooting

- **`"solution.version" in config/package-solution.json is "…", and the version in package.json is …`** Version sync stops the build before anything is compiled. Make the versions equal, as the message says, or see the options of [version sync](https://heftplugins.andrewconnell.com/plugins/version-sync/).
- **`[build:stylelint] Error: src/….scss:2:10 - …`** Stylelint found an error in a stylesheet. Fix it, or change the rule in your Stylelint config. To report errors without failing the build, set `failOn` to `"never"`, as in "Set an option of a plugin".
- **None of the four plugins is in the output.** The project has a `config/heft.json` that extends Microsoft's rig. Change its `extends`, as in "If the project has a `config/heft.json`".
- **`Cannot find module "@microsoft/spfx-web-build-rig/profiles/default/config/heft.json"`** Microsoft's rig is not installed. Add `@microsoft/spfx-web-build-rig` back to `devDependencies`, with the version of the other SPFx packages.
- **Before `heft eject-webpack`, set `rigPackageName` back to `@microsoft/spfx-web-build-rig`.** SPFx writes the new `config/heft.json` from the file of the rig, and expects the one of Microsoft. With this rig it keeps the tasks that the eject must remove. After the eject, add the plugins to `config/heft.json` one by one, as their pages describe.
- **TypeScript or ESLint has another version than before.** Heft takes both from the project's `devDependencies`, where a new SPFx project has them. If the project removed them, Heft took them from Microsoft's rig, and now takes what npm installed at the top. Add them back to `devDependencies`.
- **A plugin has a newer version than the rig installs.** The rig accepts the patch releases of each plugin. A release of the rig follows a new minor version of a plugin.

## FAQ

### How do I add Stylelint and other checks to an SPFx build without editing `heft.json`?

Install `@andrewconnell/spfx-rig`, and change `rigPackageName` in `config/rig.json` to it. The rig extends Microsoft's SharePoint Framework (SPFx) rig, so the build of SPFx stays as it is, and adds Stylelint, the SPFx doctor, version sync and build metrics with their default options. You write no `config/heft.json`.

### Does this rig replace Microsoft's SPFx rig?

No. `@andrewconnell/spfx-rig` extends `@microsoft/spfx-web-build-rig`, so keep that package installed. `tsconfig.json`, `config/sass.json` and `config/typescript.json` in the project name it too.

### Can I change an option of a plugin, or turn a plugin off, with this rig?

Yes. The rig has no options, but a `config/heft.json` in the project that extends the rig's file can set the options of a plugin, or set its task to `null` to turn it off.

### Does this rig work in an SPFx project that builds with gulp?

No. The project must build with Heft, as new projects do from SPFx 1.22 on. A project that builds with gulp cannot use `@andrewconnell/spfx-rig`.

## Supported versions

- SPFx 1.22 to 1.24
- Node.js 22.22.2 or later, and 24.15.0 or later. SPFx 1.22 supports Node.js 22 only
