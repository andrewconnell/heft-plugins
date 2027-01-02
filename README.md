# Heft plugins for SPFx

Customize the build of a SharePoint Framework (SPFx) project with JSON, without patch files.

SPFx moved its build from gulp to [Heft](https://heft.rushstack.io/), and developers lost the easy build customization that `gulpfile.js` gave them. These free, open source plugins bring it back. Install one, add a few lines to `config/heft.json`, and keep Microsoft's build as it is.

**[heftplugins.andrewconnell.com](https://heftplugins.andrewconnell.com/)** has the options, examples and troubleshooting for every plugin.

## Plugins

### Code quality

| Plugin | What it does | npm | For agents |
| --- | --- | --- | --- |
| [api-contract](https://heftplugins.andrewconnell.com/plugins/api-contract/) | Checks that TypeScript types match the schemas in a local OpenAPI file | [![@andrewconnell/heft-api-contract-plugin on npm](https://img.shields.io/npm/v/@andrewconnell/heft-api-contract-plugin?logo=npm&label=npm&color=0E1F43)](https://www.npmjs.com/package/@andrewconnell/heft-api-contract-plugin) | [Runbook](https://heftplugins.andrewconnell.com/plugins/api-contract/llms.txt) |
| [csp](https://heftplugins.andrewconnell.com/plugins/csp/) | Lists the script origins that a solution needs in the Content Security Policy | [![@andrewconnell/heft-csp-plugin on npm](https://img.shields.io/npm/v/@andrewconnell/heft-csp-plugin?logo=npm&label=npm&color=0E1F43)](https://www.npmjs.com/package/@andrewconnell/heft-csp-plugin) | [Runbook](https://heftplugins.andrewconnell.com/plugins/csp/llms.txt) |
| [eslint](https://heftplugins.andrewconnell.com/plugins/eslint/) | Lints the project with its own ESLint and config, in place of the SPFx lint task | [![@andrewconnell/heft-eslint-plugin on npm](https://img.shields.io/npm/v/@andrewconnell/heft-eslint-plugin?logo=npm&label=npm&color=0E1F43)](https://www.npmjs.com/package/@andrewconnell/heft-eslint-plugin) | [Runbook](https://heftplugins.andrewconnell.com/plugins/eslint/llms.txt) |
| [license-checker](https://heftplugins.andrewconnell.com/plugins/license-checker/) | Reports the license of every production dependency, and fails the build for one that is not allowed | [![@andrewconnell/heft-license-checker-plugin on npm](https://img.shields.io/npm/v/@andrewconnell/heft-license-checker-plugin?logo=npm&label=npm&color=0E1F43)](https://www.npmjs.com/package/@andrewconnell/heft-license-checker-plugin) | [Runbook](https://heftplugins.andrewconnell.com/plugins/license-checker/llms.txt) |
| [spfx-doctor](https://heftplugins.andrewconnell.com/plugins/spfx-doctor/) | Finds common package, bundle and Sass problems | [![@andrewconnell/heft-spfx-doctor-plugin on npm](https://img.shields.io/npm/v/@andrewconnell/heft-spfx-doctor-plugin?logo=npm&label=npm&color=0E1F43)](https://www.npmjs.com/package/@andrewconnell/heft-spfx-doctor-plugin) | [Runbook](https://heftplugins.andrewconnell.com/plugins/spfx-doctor/llms.txt) |
| [stylelint](https://heftplugins.andrewconnell.com/plugins/stylelint/) | Checks the project's stylesheets with Stylelint, in every build | [![@andrewconnell/heft-stylelint-plugin on npm](https://img.shields.io/npm/v/@andrewconnell/heft-stylelint-plugin?logo=npm&label=npm&color=0E1F43)](https://www.npmjs.com/package/@andrewconnell/heft-stylelint-plugin) | [Runbook](https://heftplugins.andrewconnell.com/plugins/stylelint/llms.txt) |

### Webpack

| Plugin | What it does | npm | For agents |
| --- | --- | --- | --- |
| [bundle-analyzer](https://heftplugins.andrewconnell.com/plugins/bundle-analyzer/) | Writes an HTML report of what is in the bundles | [![@andrewconnell/heft-bundle-analyzer-plugin on npm](https://img.shields.io/npm/v/@andrewconnell/heft-bundle-analyzer-plugin?logo=npm&label=npm&color=0E1F43)](https://www.npmjs.com/package/@andrewconnell/heft-bundle-analyzer-plugin) | [Runbook](https://heftplugins.andrewconnell.com/plugins/bundle-analyzer/llms.txt) |
| [bundle-size](https://heftplugins.andrewconnell.com/plugins/bundle-size/) | Reports the size of each bundle, and fails the build over a limit | [![@andrewconnell/heft-bundle-size-plugin on npm](https://img.shields.io/npm/v/@andrewconnell/heft-bundle-size-plugin?logo=npm&label=npm&color=0E1F43)](https://www.npmjs.com/package/@andrewconnell/heft-bundle-size-plugin) | [Runbook](https://heftplugins.andrewconnell.com/plugins/bundle-size/llms.txt) |
| [define](https://heftplugins.andrewconnell.com/plugins/define/) | Gives environment variables to the project's code at build time | [![@andrewconnell/heft-define-plugin on npm](https://img.shields.io/npm/v/@andrewconnell/heft-define-plugin?logo=npm&label=npm&color=0E1F43)](https://www.npmjs.com/package/@andrewconnell/heft-define-plugin) | [Runbook](https://heftplugins.andrewconnell.com/plugins/define/llms.txt) |
| [dev-server](https://heftplugins.andrewconnell.com/plugins/dev-server/) | Sets the port and the client settings of the dev server | [![@andrewconnell/heft-dev-server-plugin on npm](https://img.shields.io/npm/v/@andrewconnell/heft-dev-server-plugin?logo=npm&label=npm&color=0E1F43)](https://www.npmjs.com/package/@andrewconnell/heft-dev-server-plugin) | [Runbook](https://heftplugins.andrewconnell.com/plugins/dev-server/llms.txt) |
| [path-aliases](https://heftplugins.andrewconnell.com/plugins/path-aliases/) | Makes the path aliases of `tsconfig.json` work in the bundle, and in Jest | [![@andrewconnell/heft-path-aliases-plugin on npm](https://img.shields.io/npm/v/@andrewconnell/heft-path-aliases-plugin?logo=npm&label=npm&color=0E1F43)](https://www.npmjs.com/package/@andrewconnell/heft-path-aliases-plugin) | [Runbook](https://heftplugins.andrewconnell.com/plugins/path-aliases/llms.txt) |
| [webpack-config-dump](https://heftplugins.andrewconnell.com/plugins/webpack-config-dump/) | Writes the final webpack config of a build to a JSON file | [![@andrewconnell/heft-webpack-config-dump-plugin on npm](https://img.shields.io/npm/v/@andrewconnell/heft-webpack-config-dump-plugin?logo=npm&label=npm&color=0E1F43)](https://www.npmjs.com/package/@andrewconnell/heft-webpack-config-dump-plugin) | [Runbook](https://heftplugins.andrewconnell.com/plugins/webpack-config-dump/llms.txt) |
| [webpack-plugins](https://heftplugins.andrewconnell.com/plugins/webpack-plugins/) | Adds installed webpack plugins from JSON options | [![@andrewconnell/heft-webpack-plugins-plugin on npm](https://img.shields.io/npm/v/@andrewconnell/heft-webpack-plugins-plugin?logo=npm&label=npm&color=0E1F43)](https://www.npmjs.com/package/@andrewconnell/heft-webpack-plugins-plugin) | [Runbook](https://heftplugins.andrewconnell.com/plugins/webpack-plugins/llms.txt) |

### Settings and secrets

| Plugin | What it does | npm | For agents |
| --- | --- | --- | --- |
| [app-configuration](https://heftplugins.andrewconnell.com/plugins/app-configuration/) | Loads settings from Azure App Configuration into environment variables for the build | [![@andrewconnell/heft-app-configuration-plugin on npm](https://img.shields.io/npm/v/@andrewconnell/heft-app-configuration-plugin?logo=npm&label=npm&color=0E1F43)](https://www.npmjs.com/package/@andrewconnell/heft-app-configuration-plugin) | [Runbook](https://heftplugins.andrewconnell.com/plugins/app-configuration/llms.txt) |
| [env-validator](https://heftplugins.andrewconnell.com/plugins/env-validator/) | Checks the environment variables before the build starts | [![@andrewconnell/heft-env-validator-plugin on npm](https://img.shields.io/npm/v/@andrewconnell/heft-env-validator-plugin?logo=npm&label=npm&color=0E1F43)](https://www.npmjs.com/package/@andrewconnell/heft-env-validator-plugin) | [Runbook](https://heftplugins.andrewconnell.com/plugins/env-validator/llms.txt) |
| [key-vault](https://heftplugins.andrewconnell.com/plugins/key-vault/) | Loads secrets from Azure Key Vault into environment variables for the build | [![@andrewconnell/heft-key-vault-plugin on npm](https://img.shields.io/npm/v/@andrewconnell/heft-key-vault-plugin?logo=npm&label=npm&color=0E1F43)](https://www.npmjs.com/package/@andrewconnell/heft-key-vault-plugin) | [Runbook](https://heftplugins.andrewconnell.com/plugins/key-vault/llms.txt) |

### Source maps

| Plugin | What it does | npm | For agents |
| --- | --- | --- | --- |
| [source-map-upload](https://heftplugins.andrewconnell.com/plugins/source-map-upload/) | Uploads source maps of production builds to private Azure Storage, and removes them from the output | [![@andrewconnell/heft-source-map-upload-plugin on npm](https://img.shields.io/npm/v/@andrewconnell/heft-source-map-upload-plugin?logo=npm&label=npm&color=0E1F43)](https://www.npmjs.com/package/@andrewconnell/heft-source-map-upload-plugin) | [Runbook](https://heftplugins.andrewconnell.com/plugins/source-map-upload/llms.txt) |
| [source-maps](https://heftplugins.andrewconnell.com/plugins/source-maps/) | Creates source maps for production builds, and can add them to the package | [![@andrewconnell/heft-source-maps-plugin on npm](https://img.shields.io/npm/v/@andrewconnell/heft-source-maps-plugin?logo=npm&label=npm&color=0E1F43)](https://www.npmjs.com/package/@andrewconnell/heft-source-maps-plugin) | [Runbook](https://heftplugins.andrewconnell.com/plugins/source-maps/llms.txt) |

### Packaging and deployment

| Plugin | What it does | npm | For agents |
| --- | --- | --- | --- |
| [app-catalog-deploy](https://heftplugins.andrewconnell.com/plugins/app-catalog-deploy/) | Uploads the `.sppkg` to a tenant or site app catalog and deploys it, only with `--deploy` | [![@andrewconnell/heft-app-catalog-deploy-plugin on npm](https://img.shields.io/npm/v/@andrewconnell/heft-app-catalog-deploy-plugin?logo=npm&label=npm&color=0E1F43)](https://www.npmjs.com/package/@andrewconnell/heft-app-catalog-deploy-plugin) | [Runbook](https://heftplugins.andrewconnell.com/plugins/app-catalog-deploy/llms.txt) |

### Reporting

| Plugin | What it does | npm | For agents |
| --- | --- | --- | --- |
| [build-metrics](https://heftplugins.andrewconnell.com/plugins/build-metrics/) | Records the duration and result of each build in a local JSON file | [![@andrewconnell/heft-build-metrics-plugin on npm](https://img.shields.io/npm/v/@andrewconnell/heft-build-metrics-plugin?logo=npm&label=npm&color=0E1F43)](https://www.npmjs.com/package/@andrewconnell/heft-build-metrics-plugin) | [Runbook](https://heftplugins.andrewconnell.com/plugins/build-metrics/llms.txt) |
| [version-sync](https://heftplugins.andrewconnell.com/plugins/version-sync/) | Checks that `package.json` and `package-solution.json` have the same version | [![@andrewconnell/heft-version-sync-plugin on npm](https://img.shields.io/npm/v/@andrewconnell/heft-version-sync-plugin?logo=npm&label=npm&color=0E1F43)](https://www.npmjs.com/package/@andrewconnell/heft-version-sync-plugin) | [Runbook](https://heftplugins.andrewconnell.com/plugins/version-sync/llms.txt) |

## Presets and tools

Packages for an SPFx project that are not Heft plugins. Each one's page says how to set it up.

| Package | What it does | npm | For agents |
| --- | --- | --- | --- |
| [heft-plugins](https://heftplugins.andrewconnell.com/plugins/heft-plugins/) | Installs a Heft plugin in a SharePoint Framework project and adds it to `config/heft.json`, with one command. | [![@andrewconnell/heft-plugins on npm](https://img.shields.io/npm/v/@andrewconnell/heft-plugins?logo=npm&label=npm&color=0E1F43)](https://www.npmjs.com/package/@andrewconnell/heft-plugins) | [Runbook](https://heftplugins.andrewconnell.com/plugins/heft-plugins/llms.txt) |
| [jest-config-spfx](https://heftplugins.andrewconnell.com/plugins/jest-config-spfx/) | Jest config with coverage, React support and mocks for what does not load in Jest | [![@andrewconnell/jest-config-spfx on npm](https://img.shields.io/npm/v/@andrewconnell/jest-config-spfx?logo=npm&label=npm&color=0E1F43)](https://www.npmjs.com/package/@andrewconnell/jest-config-spfx) | [Runbook](https://heftplugins.andrewconnell.com/plugins/jest-config-spfx/llms.txt) |
| [spfx-rig](https://heftplugins.andrewconnell.com/plugins/spfx-rig/) | Microsoft's SharePoint Framework rig, with Stylelint, the SPFx doctor, version sync and build metrics already in the build. | [![@andrewconnell/spfx-rig on npm](https://img.shields.io/npm/v/@andrewconnell/spfx-rig?logo=npm&label=npm&color=0E1F43)](https://www.npmjs.com/package/@andrewconnell/spfx-rig) | [Runbook](https://heftplugins.andrewconnell.com/plugins/spfx-rig/llms.txt) |

## Quick start

This adds the stylelint plugin to an SPFx project. The page of each plugin has its own snippet, because some go in another place in `config/heft.json`.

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

Every plugin and package has a runbook that an agent can follow. It says what to check first, what needs your approval, how to test each step and how to undo it. The tables above link to each one. To use one, give your agent a prompt such as this:

```text
Read https://heftplugins.andrewconnell.com/plugins/stylelint/llms.txt and follow it to add @andrewconnell/heft-stylelint-plugin to this SPFx project.
```

To let an agent find the right plugin, point it at one of these:

- [`llms.txt`](https://heftplugins.andrewconnell.com/llms.txt): every plugin and package, with what it does and its runbook
- [`catalog.json`](https://heftplugins.andrewconnell.com/catalog.json): the same list as data

Or install the [agent skill](skills/README.md), and ask for what you want in your own words, such as "lint the SCSS in every build". The skill picks the plugin from the catalog and follows its runbook:

```bash
npx skills add andrewconnell/heft-plugins
```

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
