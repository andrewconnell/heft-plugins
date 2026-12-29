# @andrewconnell/heft-webpack-config-dump-plugin

Writes the final webpack config of a SharePoint Framework build to a JSON file.

SharePoint Framework (SPFx) projects have no `webpack.config.js`. The build creates the config, and patches and plugins change it, so there is no file that shows what webpack gets. This plugin writes that file in every build. It does not change the config, works without any options and collects no data.

## Install

```bash
npm install --save-dev @andrewconnell/heft-webpack-config-dump-plugin
```

## Configure

Add the task to `config/heft.json`. A new SPFx project does not have this file, so create it:

```json
{
  "$schema": "https://developer.microsoft.com/json-schemas/heft/v0/heft.schema.json",
  "extends": "@microsoft/spfx-web-build-rig/profiles/default/config/heft.json",
  "phasesByName": {
    "build": {
      "tasksByName": {
        "webpack-config-dump": {
          "taskPlugin": {
            "pluginPackage": "@andrewconnell/heft-webpack-config-dump-plugin"
          }
        }
      }
    }
  }
}
```

If the file exists, add only the `webpack-config-dump` task to `phasesByName.build.tasksByName`.

Each kind of build writes its own file in `temp/webpack/config`:

| Build | File |
| --- | --- |
| `heft build --production` | `webpack.json` |
| `heft build` | `webpack.dev.json` |
| `heft start` | `webpack.dev.serve.json` |

Webpack gets its config once, so `heft start` writes the file once. Start it again after you change the config. A build first removes the file that it is going to write, so a build that has no config leaves no old file behind.

## Options

Options go in `options`, next to `pluginPackage`.

| Option | Type | Default | What it does |
| --- | --- | --- | --- |
| `outputFolder` | `string` | `"temp/webpack/config"` | Folder to write the config to, relative to the project folder |

An option with the wrong name or type fails the build.

### How to read the file

The file is for people. It cannot be used as a webpack config, because JSON has no functions or regular expressions. These are written as text:

| In the config | In the file |
| --- | --- |
| Function or class | `"[function pickLoader]"`, `"[class Resolver]"`. Never its source |
| Regular expression | `"/\\.css$/i"` |
| Plugin | An object with its settings, and its name in `$class` |
| An object inside a plugin, such as a logger | `"[Terminal]"` |
| `Map`, `Set` | An object with `$class` |
| `undefined`, `10n`, `NaN` | `"[undefined]"`, `"[BigInt 10]"`, `"[NaN]"` |
| An object that is already in the file, or that contains itself | `"[see $.plugins[2]._options]"`, where `$` is the whole config |
| A value that can be a secret | `"[hidden]"` |

Settings that a plugin keeps in private fields are not in the file.

### Secrets

A webpack config often holds secrets, because plugins get tokens and values from environment variables. The plugin replaces these with `[hidden]`, and there is no option to show them:

- Every text and number that `DefinePlugin` and `EnvironmentPlugin` put into the bundle. The names stay, and so do `true` and `false`
- Every value under a name such as `token`, `password`, `apiKey`, `Authorization` or `cert`
- The value of every environment variable with such a name, wherever it is in the config, when it has 6 characters or more
- Passwords in addresses, `Bearer` tokens, private keys, and values such as `sig=…` and `AccountKey=…`

**This cannot find every secret.** A password in a setting named `label` stays readable, unless it comes from an environment variable with a telling name. The file also has the paths of your computer. Read it before you share it.

SPFx projects ignore `temp` in Git, so the default folder is not committed. If you set `outputFolder`, choose a folder that Git ignores and that is not deployed. Do not use `dist` or `release`.

### What the file does not show

The file has the config after SPFx, its `config/spfx-customize-webpack.js` and `config/webpack-patch.json`, and other Heft plugins changed it. These changes come later, and are not in it:

- The defaults that webpack adds for settings that nobody set
- Changes that a webpack plugin makes when webpack starts it
- The file watcher that Heft adds as a plugin in `heft start`

## Examples

Compare the config of a development build with that of a production build:

```bash
npx heft build --clean
npx heft build --clean --production
diff temp/webpack/config/webpack.dev.json temp/webpack/config/webpack.json
```

Write to another folder. In `config/heft.json`:

```json
"taskPlugin": {
  "pluginPackage": "@andrewconnell/heft-webpack-config-dump-plugin",
  "options": {
    "outputFolder": "temp/config-dump"
  }
}
```

## Troubleshooting

- **`Could not write …`** The build cannot write to `outputFolder`. The message has the reason, such as a file with the name of the folder. It fails the `webpack` task, so it starts with `[build:webpack]`.
- **`Nothing to write: this phase has no webpack task …`** The build passes. Move the task to the phase that runs webpack, which is `build` in SPFx projects.
- **No `Wrote …` line, and `No Webpack configuration found`:** SPFx has no config for this project. Check `config/config.json`.
- **A change is not in the file while `heft start` runs.** Start it again.
- **An old file stays** when you change `outputFolder`, or no longer run that kind of build. `heft clean` does not remove it. Delete the folder.
- **A setting that is not secret is `[hidden]`.** Its name looks like a secret, or its text is also the value of an environment variable that does.

## Supported versions

- SPFx 1.22 to 1.24
- Node.js 22.22.2 or later, and 24.15.0 or later. SPFx 1.22 supports Node.js 22 only
