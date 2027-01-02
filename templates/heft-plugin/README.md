# @andrewconnell/heft-{{name}}-plugin

{{description}}

[Documentation](https://heftplugins.andrewconnell.com/plugins/{{name}}/) · [Runbook for AI agents](https://heftplugins.andrewconnell.com/plugins/{{name}}/llms.txt) · [All plugins](https://heftplugins.andrewconnell.com/)

TODO: one or two sentences on the problem this solves in a SharePoint Framework (SPFx) project. The plugin collects no data.

## Install

The project must build with Heft, as new projects do from SPFx 1.22 on. A project that builds with gulp cannot use this plugin.

```bash
npm install --save-dev @andrewconnell/heft-{{name}}-plugin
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
        "{{name}}": {
          "taskPlugin": {
            "pluginPackage": "@andrewconnell/heft-{{name}}-plugin",
            "options": {
              "forbidden": "FIXME"
            }
          }
        }
      }
    }
  }
}
```

If the file exists, add only the `{{name}}` task to `phasesByName.build.tasksByName`.

Then run `npx heft build --clean`. TODO: the line that the output has when the plugin works.

## Options

| Option | Type | Default | What it does |
| --- | --- | --- | --- |
| `files` | `string[]` | `["src/**/*.ts", "src/**/*.tsx"]` | Globs of the files to check, relative to the project folder |
| `forbidden` | `string` | none | Text that must not appear in the files. Without it, the plugin does nothing |

An option with the wrong name or type fails the build.

## Examples

TODO: one or two setups that people will copy.

## Troubleshooting

TODO: each message that the plugin can print, what it means, and what to do.

## FAQ

### TODO: a question that people ask about the plugin, which ends with a question mark?

TODO: the answer, in one or two paragraphs that say only what this README says elsewhere. Write three to five questions.

## Supported versions

- SPFx 1.22 to 1.24
- Node.js 22.22.2 or later, and 24.15.0 or later. SPFx 1.22 supports Node.js 22 only
