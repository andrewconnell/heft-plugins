# @andrewconnell/heft-webpack-config-dump-plugin

Writes the final webpack config of a SharePoint Framework build to a JSON file.

[Documentation](https://heftplugins.andrewconnell.com/plugins/webpack-config-dump/) · [Runbook for AI agents](https://heftplugins.andrewconnell.com/plugins/webpack-config-dump/llms.txt) · [All plugins](https://heftplugins.andrewconnell.com/)

SharePoint Framework (SPFx) projects have no `webpack.config.js`. The build creates the config, and patches and plugins change it, so there is no file that shows what webpack gets. This plugin writes that file in every build. It does not change the config, works without any options and collects no data.

## Install

The project must build with Heft, as new projects do from SPFx 1.22 on. A project that builds with gulp cannot use this plugin.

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

Then run `npx heft build --clean`. The output has the line `[build:webpack-config-dump] Wrote temp/webpack/config/webpack.dev.json`.

Each kind of build writes its own file in `temp/webpack/config`:

| Build | File |
| --- | --- |
| `heft build --production` | `webpack.json` |
| `heft build`, `heft build-watch` | `webpack.dev.json` |
| `heft start` | `webpack.dev.serve.json` |
| `heft start --production` | `webpack.serve.json` |

Webpack gets its config once, so `heft start` and `heft build-watch` write the file once. Start them again after you change the config. A build first removes the file that it is going to write, so a build that has no config leaves no old file behind.

## Options

Options go in `options`, next to `pluginPackage`.

| Option | Type | Default | What it does |
| --- | --- | --- | --- |
| `outputFolder` | `string` | `"temp/webpack/config"` | Folder to write the config to, relative to the project folder. It can be outside the project, as `../dumps` or a full path |

An option with the wrong name or type fails the build.

### How to read the file

The file is for people. It cannot be used as a webpack config, because JSON has no functions or regular expressions. These are written as text:

| In the config | In the file |
| --- | --- |
| Function or class | `"[function pickLoader]"`, `"[class Resolver]"`. Never its source |
| Regular expression | `"/\\.css$/i"` |
| Plugin | An object with its settings, and its name in `$class` |
| An object inside a plugin, such as a logger | `"[Terminal]"` |
| `Map`, `Set` | An object with `$class`. A `Map` whose keys are not all text has a list of `entries` |
| `undefined`, `10n`, `NaN` | `"[undefined]"`, `"[BigInt 10]"`, `"[NaN]"` |
| An object that is already in the file, or that contains itself | `"[see $.plugins[2]._options]"`, where `$` is the whole config |
| A value that can be a secret | `"[hidden]"` |

Settings that a plugin keeps in private fields are not in the file.

### Secrets

A webpack config often holds secrets, because plugins get tokens and values from environment variables. The plugin replaces these with `[hidden]`, and there is no option to show them:

- **Values for the bundle:** every text and number in `DefinePlugin` and `EnvironmentPlugin`, and in settings such as `env`. The names stay, and so do `true`, `false`, and a `NODE_ENV` of `development` or `production`
- **Values with a telling name:** a name with a word such as `password`, `token`, `secret`, `authorization`, `cookie`, `cert`, `sas` or `jwt` in it, or with a word that ends in `key`. This includes `{ key: 'Authorization', value: '…' }`. The names of entries and aliases do not count
- **Values of environment variables with a telling name,** when they have 6 characters or more. They are replaced in every text, also in base64 or encoded for an address, and as a number
- **Texts that mention a secret,** such as `Password=…`, `"token": "…"`, `Authorization: …`, `Bearer …` or a private key. The whole text is hidden, because it is not certain where the secret ends
- **Parts of addresses:** the user and password, and everything after the `?` of an `http` or `https` address

**This cannot find every secret.** It goes by names and by what is around a value. A password in a setting named `label`, or in a list such as `['--token', '…']`, stays readable, unless it comes from an environment variable with a telling name. The file also has the paths of your computer. Read it before you share it.

SPFx projects ignore `temp` in Git, so the default folder is not committed. If you set `outputFolder` to a folder in the project, choose one that Git ignores and that is not deployed. Do not use `dist` or `release`.

### What the file does not show

The file has the config after SPFx, its `config/spfx-customize-webpack.js` and `config/webpack-patch.json`, and other Heft plugins changed it. These changes come later, and are not in it:

- The defaults that webpack adds for settings that nobody set
- Changes that a webpack plugin makes when webpack starts it
- Changes that another Heft plugin makes late, in the hook that reads the final config. No plugin should do that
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
- **A setting that is not secret is `[hidden]`.** Its name looks like a secret, its text mentions one, or its text is also the value of an environment variable whose name looks like a secret.

## FAQ

### How do I see the webpack config of an SPFx project?

SharePoint Framework (SPFx) projects have no `webpack.config.js`. The build creates the config, and patches and plugins change it. `@andrewconnell/heft-webpack-config-dump-plugin` is a Heft plugin that writes the final config to a JSON file in `temp/webpack/config` in every build.

### Does the webpack config dump plugin change the SPFx build?

No. `@andrewconnell/heft-webpack-config-dump-plugin` does not change the webpack config. It only writes the config to a file.

The file is for people. It cannot be used as a webpack config, because JSON has no functions or regular expressions, so the plugin writes these as text.

### Does the dumped webpack config show changes from spfx-customize-webpack.js and webpack-patch.json?

Yes. The file that `@andrewconnell/heft-webpack-config-dump-plugin` writes has the config after SPFx, the project's `config/spfx-customize-webpack.js` and `config/webpack-patch.json`, and other Heft plugins changed it.

Some changes come later and are not in the file, such as the defaults that webpack adds for settings that nobody set, and changes that a webpack plugin makes when webpack starts it.

### Are secrets written to the dumped webpack config file?

`@andrewconnell/heft-webpack-config-dump-plugin` replaces values that can be a secret with `[hidden]`, such as the values in `DefinePlugin` and values with a name that has `password`, `token` or `secret` in it. There is no option to show them.

The plugin cannot find every secret, because it goes by names and by what is around a value. The file also has the paths of your computer, so read it before you share it.

### Which file has the webpack config of a production build or of heft start?

`@andrewconnell/heft-webpack-config-dump-plugin` writes one file for each kind of build, in `temp/webpack/config` by default. `heft build --production` writes `webpack.json`, `heft build` and `heft build-watch` write `webpack.dev.json`, `heft start` writes `webpack.dev.serve.json`, and `heft start --production` writes `webpack.serve.json`.

Webpack gets its config once, so `heft start` and `heft build-watch` write the file once. Start them again after you change the config.

## Supported versions

- SPFx 1.22 to 1.24
- Node.js 22.22.2 or later, and 24.15.0 or later. SPFx 1.22 supports Node.js 22 only
