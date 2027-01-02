# @andrewconnell/heft-webpack-plugins-plugin

Adds installed webpack plugins to a SharePoint Framework build from JSON options.

[Documentation](https://heftplugins.andrewconnell.com/plugins/webpack-plugins/) · [Runbook for AI agents](https://heftplugins.andrewconnell.com/plugins/webpack-plugins/llms.txt) · [All plugins](https://heftplugins.andrewconnell.com/)

SharePoint Framework (SPFx) projects have no `webpack.config.js`, so there is no list to add a webpack plugin to. With this plugin you list webpack plugins and their options in `config/heft.json`, without a patch file or code. It works with webpack's own plugins and with the ones that you install from npm. It collects no data. The webpack plugins that you list can, so check what they do.

## Install

The project must build with Heft, as new projects do from SPFx 1.22 on. A project that builds with gulp cannot use this plugin.

```bash
npm install --save-dev @andrewconnell/heft-webpack-plugins-plugin
```

## Configure

Add the task to `config/heft.json`. A new SPFx project does not have this file, so create it. This example adds a comment to each bundle, with a plugin that is part of webpack:

```json
{
  "$schema": "https://developer.microsoft.com/json-schemas/heft/v0/heft.schema.json",
  "extends": "@microsoft/spfx-web-build-rig/profiles/default/config/heft.json",
  "phasesByName": {
    "build": {
      "tasksByName": {
        "webpack-plugins": {
          "taskPlugin": {
            "pluginPackage": "@andrewconnell/heft-webpack-plugins-plugin",
            "options": {
              "plugins": [
                {
                  "package": "webpack",
                  "export": "BannerPlugin",
                  "options": { "banner": "Built with Heft" }
                }
              ]
            }
          }
        }
      }
    }
  }
}
```

If the file exists, add only the `webpack-plugins` task to `phasesByName.build.tasksByName`.

Then run `npx heft build --clean`. The output has the line `[build:webpack-plugins] Added 1 webpack plugin: webpack BannerPlugin`.

## Options

Options go in `options`, next to `pluginPackage`.

| Option | Type | Default | What it does |
| --- | --- | --- | --- |
| `plugins` | `object[]` | `[]` | The webpack plugins to add, in this order, after the ones that the build has. Without any, the plugin logs a line and the build passes |
| `plugins[].package` | `string` | required | Name of an installed npm package, such as `copy-webpack-plugin` or `webpack` |
| `plugins[].export` | `string` | see below | Name of the plugin's export. Without it: the default export if it is a class with `apply`, then the only such class among the other exports, then a default export that is another class or a function |
| `plugins[].options` | any JSON value | none | The first argument of the plugin's constructor or function. Without it, there is no argument |

An option with the wrong name or type fails the build. So does a plugin that cannot be found, loaded or created. The message names its place in the list, starting at `plugins[0]`.

### Which export it uses

Without `export`, it uses the first of these that the package has:

1. The default export, if it is a class with an `apply` method, as most webpack plugins are
1. The only such class among the other exports. If there are several, the build fails and lists them
1. The default export, if it is another class or a function that returns the plugin

With `export`, it uses that export, which can be a class or a function that returns the plugin. `"export": "default"` is the default export.

To translate an example from a plugin's documentation:

| In JavaScript | `package` | `export` |
| --- | --- | --- |
| `const CopyPlugin = require('copy-webpack-plugin')` | `copy-webpack-plugin` | not needed |
| `import ESLintPlugin from 'eslint-webpack-plugin'` | `eslint-webpack-plugin` | not needed |
| `const { BundleAnalyzerPlugin } = require('webpack-bundle-analyzer')` | `webpack-bundle-analyzer` | not needed, because it is the only one |
| `new webpack.BannerPlugin(…)` | `webpack` | `BannerPlugin` |
| `new webpack.optimize.LimitChunkCountPlugin(…)` | `webpack/lib/optimize/LimitChunkCountPlugin` | not needed |

CommonJS and ESM packages both work.

### Plugins that are part of webpack

`"package": "webpack"` works, and you do not need to install webpack. It is the webpack that runs the build, which SPFx brings. Set `export`, because webpack has many plugins. A plugin in a group, such as `webpack.optimize`, needs its file, as in the table above.

Do not install webpack for this. If another package needs it in your project, install the version of the build, and no other.

### Limits

- **Only JSON:** a setting that needs a function, a regular expression or an environment variable cannot be written here. Use `config/spfx-customize-webpack.js` for that plugin
- **One argument:** a plugin with more than one argument, such as `NormalModuleReplacementPlugin`, cannot be used
- **Objects with `apply` only:** webpack also accepts a plain function as a plugin, and this plugin does not. A package that returns a function, such as `webpack-node-externals`, is usually not a plugin but a value for another setting
- **Packages only:** a path to a file in the project, such as `./my-plugin.js`, is not accepted

### When it runs

The plugins are added in development, production and watch builds. Webpack gets its config once, so `heft start` and `heft build-watch` create the plugins once. Start them again after you change `config/heft.json` or update a package.

If a project has more than one webpack config, each config gets its own instance of every plugin.

The project's `config/webpack-patch.json` and `config/spfx-customize-webpack.js` run later, so they can still change or remove what this plugin added.

### Private values

The plugin never logs `options`. If a plugin cannot be created, the values in `options` are replaced with `[hidden]` in the message. A value with fewer than four characters is replaced only where it is a word of its own. A part of a value next to `...` is replaced too, because Node.js shortens long texts that way. This cannot find a value that the plugin changed first, a part that is shortened in another way, or a single character of it, and it does not cover what a webpack plugin logs or writes itself.

`config/heft.json` is usually in Git, so do not put secrets in it.

## Examples

Copy files to `dist`, and write a report of the bundle's size. Install both packages first:

```bash
npm install --save-dev copy-webpack-plugin webpack-bundle-analyzer
```

In `config/heft.json`:

```json
"options": {
  "plugins": [
    {
      "package": "copy-webpack-plugin",
      "options": { "patterns": [{ "from": "assets", "to": "assets" }] }
    },
    {
      "package": "webpack-bundle-analyzer",
      "options": { "analyzerMode": "static", "openAnalyzer": false, "reportFilename": "../temp/bundle-report.html" }
    }
  ]
}
```

Use the same plugin twice, with other options:

```json
"options": {
  "plugins": [
    { "package": "webpack", "export": "BannerPlugin", "options": { "banner": "First line" } },
    { "package": "webpack", "export": "BannerPlugin", "options": { "banner": "Last line", "footer": true } }
  ]
}
```

## Troubleshooting

The first messages start with `Could not add "plugins[0]" (…) in config/heft.json`. They fail the `webpack` task, so the line starts with `[build:webpack]`.

- **`it cannot be found in this project`** Install the package that the message names, or correct `package`.
- **`it is installed, but the package … has no file`** Correct the part of `package` after the package's name.
- **`it is installed, but the file that it should load is missing`** Install the package again. If that does not help, the package is broken.
- **`the webpack of this build does not have it`** Correct the path after `webpack/`. The files are in `node_modules/webpack/lib`.
- **`Heft cannot find the webpack of this build`** Neither the project nor SPFx's rig has webpack. Check that the packages are installed. If they are, remove the entry, build once, and install the version in the line `Using Webpack version …`.
- **`it is installed, but Node.js cannot find what to load`** The package does not offer the file in `package`. Use the package's name without a path.
- **`it is installed, but cannot be loaded`** The message ends with the reason. `Cannot find module 'webpack'` is common with pnpm, which does not let a package use one that it did not declare. The message then has the command that installs the version of this build. If a file such as `webpack/lib/…` is missing instead, the plugin does not support this version of webpack. Install another version of the plugin.
- **`it is not clear which export to use`** Set `export` to one of the names in the message.
- **`it has no export "…"`**, **`its export "…" is not a class or a function`**, **`its export "…" cannot be read`** or **`it has no webpack plugin`** Correct `export` or `package`. The message lists what the package has.
- **`what it creates has no "apply" method`** The export is a class or a function, and not a webpack plugin. This is also the message when it returns a plain function. Set `export`.
- **`it could not be created`** The webpack plugin refused `options`. The message ends with its reason.
- **`must match pattern`** `package` is a path. Only packages are accepted.
- **An error that does not name an entry** comes from webpack or from a webpack plugin that was added. Remove the entries one at a time to find which.
- **`Nothing to add. List webpack plugins …`** The build passes. Set the `plugins` option.
- **`Nothing to add to: this phase has no webpack task …`** The build passes. Move the task to the phase that runs webpack, which is `build` in SPFx projects.

## FAQ

### How do I add a webpack plugin to an SPFx project that has no webpack.config.js?

Install `@andrewconnell/heft-webpack-plugins-plugin`, and list the webpack plugins and their options in `config/heft.json`. This Heft plugin adds them to the SharePoint Framework (SPFx) build, after the webpack plugins that the build has, without a patch file or code. It works with webpack's own plugins and with the ones that you install from npm.

### Do I need to install webpack to use one of its built-in plugins, such as BannerPlugin?

No. With `@andrewconnell/heft-webpack-plugins-plugin`, `"package": "webpack"` is the webpack that runs the build, which SPFx brings. Set `export` to the name of the plugin, such as `BannerPlugin`, because webpack has many plugins.

Do not install webpack for this. If another package needs it in your project, install the version of the build, and no other.

### Which webpack plugins cannot be added from JSON options?

`@andrewconnell/heft-webpack-plugins-plugin` takes a plugin's options as JSON, so a setting that needs a function, a regular expression or an environment variable cannot be written. A plugin with more than one argument, such as `NormalModuleReplacementPlugin`, cannot be used either. For such a plugin, use `config/spfx-customize-webpack.js`.

Only installed packages are accepted. A path to a file in the project, such as `./my-plugin.js`, is not.

### Can I use this plugin together with webpack-patch.json and spfx-customize-webpack.js?

Yes. The project's `config/webpack-patch.json` and `config/spfx-customize-webpack.js` run after `@andrewconnell/heft-webpack-plugins-plugin`, so they can still change or remove the webpack plugins that it added.

### Are the webpack plugins added in production builds and in heft start?

Yes. `@andrewconnell/heft-webpack-plugins-plugin` adds the webpack plugins in development, production and watch builds.

Webpack gets its config once, so `heft start` and `heft build-watch` create the plugins once. Start them again after you change `config/heft.json` or update a package.

## Supported versions

- SPFx 1.22 to 1.24
- Node.js 22.22.2 or later, and 24.15.0 or later. SPFx 1.22 supports Node.js 22 only
