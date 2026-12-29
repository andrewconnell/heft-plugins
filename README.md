# Heft plugins for SPFx

Customize the build of a SharePoint Framework (SPFx) project with JSON, without patch files.

SPFx moved its build from gulp to [Heft](https://heft.rushstack.io/), and developers lost the easy build customization that `gulpfile.js` gave them. These free, open source plugins bring it back. Install one, add a few lines to `config/heft.json`, and keep Microsoft's build as it is.

**[heftplugins.andrewconnell.com](https://heftplugins.andrewconnell.com/)** has the options, examples and troubleshooting for every plugin.

## Plugins

### Code quality

| Plugin | What it does | npm | For agents |
| --- | --- | --- | --- |
| [stylelint](https://heftplugins.andrewconnell.com/plugins/stylelint/) | Checks the project's stylesheets with Stylelint, in every build | [![@andrewconnell/heft-stylelint-plugin on npm](https://img.shields.io/npm/v/@andrewconnell/heft-stylelint-plugin?logo=npm&label=npm&color=0E1F43)](https://www.npmjs.com/package/@andrewconnell/heft-stylelint-plugin) | [Runbook](https://heftplugins.andrewconnell.com/plugins/stylelint/llms.txt) |

### Webpack

| Plugin | What it does | npm | For agents |
| --- | --- | --- | --- |
| [webpack-config-dump](https://heftplugins.andrewconnell.com/plugins/webpack-config-dump/) | Writes the final webpack config of a build to a JSON file | [![@andrewconnell/heft-webpack-config-dump-plugin on npm](https://img.shields.io/npm/v/@andrewconnell/heft-webpack-config-dump-plugin?logo=npm&label=npm&color=0E1F43)](https://www.npmjs.com/package/@andrewconnell/heft-webpack-config-dump-plugin) | [Runbook](https://heftplugins.andrewconnell.com/plugins/webpack-config-dump/llms.txt) |

## Quick start

This adds the stylelint plugin to an SPFx project. The other plugins work the same way.

1. Install the plugin in the project's folder:

    ```bash
    npm install --save-dev @andrewconnell/heft-stylelint-plugin
    ```

1. Add its task to `config/heft.json`. A new SPFx project does not have this file, so create it:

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

1. Build the project:

    ```bash
    npx heft build --clean
    ```

    The output has lines that start with `[build:stylelint]`. An error in a stylesheet fails the build.

## For AI agents

Every plugin has a runbook that an agent can follow. It says what to check first, what needs your approval, how to test each step and how to undo it. The tables above link to each one. To use one, give your agent a prompt such as this:

```text
Read https://heftplugins.andrewconnell.com/plugins/stylelint/llms.txt and follow it to add @andrewconnell/heft-stylelint-plugin to this SPFx project.
```

To let an agent find the right plugin, point it at one of these:

- [`llms.txt`](https://heftplugins.andrewconnell.com/llms.txt): every plugin, with what it does and its runbook
- [`catalog.json`](https://heftplugins.andrewconnell.com/catalog.json): the same plugins as data

## Supported versions

- SPFx 1.22 to 1.24
- Node.js 22.22.2 or later, and 24.15.0 or later. SPFx 1.22 supports Node.js 22 only

## Privacy

The plugins collect no data. They have no telemetry and no install scripts, and [a check](scripts/plugin-rules.mts) on every pull request looks for both. See [the decision](docs/adrs/0002-no-telemetry-or-install-scripts.md).

## Help and contributing

- **Report a problem or suggest a plugin:** [open an issue](https://github.com/andrewconnell/heft-plugins/issues/new/choose)
- **Contribute:** read [`CONTRIBUTING.md`](CONTRIBUTING.md)

## License

[MIT](LICENSE)
