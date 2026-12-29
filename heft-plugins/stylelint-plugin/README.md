# Heft Stylelint Plugin

Plugin package for linting stylesheets with [Stylelint](https://stylelint.io/) with [Heft](https://heft.rushstack.io).

> [!IMPORTANT]
> This package is not on npm yet. It replaces `@voitanos/heft-stylelint-plugin`, which stops at `0.1.0-beta.11` under the `@next` tag.

## Installation

1. Install the plugin package in your project as a dev dependency:

    ```console
    npm install @andrewconnell/heft-stylelint-plugin --save-dev
    ```

1. Add the plugin to an existing and/or new Heft phrase. For example, the following **./config/heft.json** will add it to an existing **build** phase and create a new **stylelint** phase.

    ```json
    {
      "$schema": "https://developer.microsoft.com/json-schemas/heft/v0/heft.schema.json",
      "extends": "@microsoft/spfx-web-build-rig/profiles/default/config/heft.json",
      "phasesByName": {
        "build": {
          "tasksByName": {
            "stylelint-plugin": {
              "taskDependencies": [ "sass" ],
              "taskPlugin": {
                "pluginPackage": "@andrewconnell/heft-stylelint-plugin"
              }
            }
          }
        },
        "stylelint-phase": {
          "tasksByName": {
            "stylelint-plugin": {
              "taskPlugin": {
                "pluginPackage": "@andrewconnell/heft-stylelint-plugin",
                "pluginName": "stylelint-plugin"
              }
            }
          }
        }
      }
    }
    ```

1. Add a stylelint configuration file to the root of the project: **./.stylelintrc**

    ```json
    {
      "extends": "stylelint-config-standard-scss",
      "rules": {}
    }
    ```
