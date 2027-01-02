# @andrewconnell/heft-plugins

Installs a Heft plugin in a SharePoint Framework project and adds it to `config/heft.json`, with one command.

[Documentation](https://heftplugins.andrewconnell.com/plugins/heft-plugins/) · [Runbook for AI agents](https://heftplugins.andrewconnell.com/plugins/heft-plugins/llms.txt) · [All plugins](https://heftplugins.andrewconnell.com/)

Each plugin in the [catalog](https://heftplugins.andrewconnell.com/) needs two steps: install its package, and add it to `config/heft.json` in the right place. That place is not the same for every plugin: most are a task in the `build` phase, some need a phase of their own, and some are not a task at all. This command does both steps for the plugin that you name:

```bash
npx @andrewconnell/heft-plugins add stylelint
```

- **It shows the change and asks first.** `--yes` skips the question
- **It keeps what is in `config/heft.json`:** comments, the order and the layout of the entries, and every value. It only adds
- **It creates the file** when the project does not have one, as a new SharePoint Framework (SPFx) project does not
- **It is safe to run again.** A plugin that is already there is not added twice
- **It adds a plugin without options.** Every plugin in the catalog works, or says what it needs, without them

The command makes no network calls and collects no data. It starts `npm install`, which downloads the plugin from the npm registry.

## Install

The project must build with Heft, as new projects do from SPFx 1.22 on. A project that builds with gulp cannot use the plugins.

There is nothing to install. Run the command with `npx`, in the folder of the SPFx project:

```bash
npx @andrewconnell/heft-plugins add <plugin>
```

`<plugin>` is the name of a plugin, such as `stylelint` or `bundle-size`. The name of its package, `@andrewconnell/heft-stylelint-plugin`, works too. Run the command with `--help` for the list, or see the [catalog](https://heftplugins.andrewconnell.com/).

## Configure

The command has no configuration. It writes the `config/heft.json` that the plugin's own page shows under "Configure", without the example options. For `add stylelint` in a new project, it creates this file:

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

If the file exists, the command adds only what is missing, and keeps the file's own `$schema` and `extends`. Before it changes anything, it shows what it will do:

```text
This runs:

  npm install --save-dev @andrewconnell/heft-stylelint-plugin

This changes config/heft.json:

  ...
      "build": {
        // our own check
        "tasksByName": {
-         "own-check": { "taskPlugin": { "pluginPackage": "own-check-plugin" } }
+         "own-check": { "taskPlugin": { "pluginPackage": "own-check-plugin" } },
+         "stylelint": {
+           "taskPlugin": {
+             "pluginPackage": "@andrewconnell/heft-stylelint-plugin"
+           }
+         }
        }
      }
    }
  ...

Make this change? (y/N)
```

After a `y`, it installs the package and then writes the file. Then run `npx heft build --clean` to see the plugin work. To set the plugin's options, add `options` next to `pluginPackage`, as the plugin's page shows.

## Options

| Option | What it does |
| --- | --- |
| `--yes`, `-y` | Makes the change without asking. Use it where nobody can answer, such as in a script or from an AI agent |
| `--help`, `-h` | Shows how to use the command, and the names of the plugins |

An option that the command does not know stops it, and the message names the option.

### What the command does in each case

| The project | What happens |
| --- | --- |
| Has no `config/heft.json` | Installs the package, and creates the file. It extends the config of Microsoft's rig, as the plugin's page shows |
| Has a `config/heft.json` | Installs the package, and adds the plugin to the file |
| Already lists the package in `package.json` | Does not run `npm install`, and adds the plugin to the file |
| Already loads the plugin in `config/heft.json`, in any task or phase | Leaves the file alone, and installs the package if `package.json` does not list it |
| Has both | Says so, and changes nothing |

Some plugins need more than a task. The command adds all of it:

- **A phase of their own,** and the phases that must wait for it: `app-configuration`, `env-validator`, `key-vault` and `version-sync`
- **Another plugin:** `source-map-upload` also installs and adds `source-maps`, which it needs
- **An entry in `heftPlugins`** in place of a task: `build-metrics`
- **A task of the rig that they replace:** `eslint`

### When it fails

The command stops with exit code 1 and a message that says what to fix. It has changed nothing then, with one exception: when `npm install` fails part of the way, npm may have changed `package.json`.

| Problem | Message starts with |
| --- | --- |
| `config/heft.json` is not valid JSON, or is not a file that you may read. Comments and a comma after the last entry are fine | `config/heft.json cannot be read:`, with the line and the column |
| A value in `config/heft.json` is of the wrong kind, such as a list where an object belongs | `config/heft.json: "phasesByName" must be an object` |
| A task has the name that the plugin's task needs, and loads something else | `config/heft.json already has a task "lint" in the phase "build"` |
| The folder has no `package.json`, or it is not valid JSON | `There is no package.json in`, or `package.json cannot be read:` |
| There is no `config/heft.json`, and `package.json` does not list `@microsoft/spfx-web-build-rig` | `package.json does not list @microsoft/spfx-web-build-rig` |
| npm cannot install the package | `npm could not install`. `config/heft.json` is not changed |
| Nobody can answer the question, and `--yes` is not set | `Nobody can answer the question here` |
| The name is not a plugin | `There is no plugin`, with the names that are |

## Examples

### Add a plugin from a script

```bash
npx @andrewconnell/heft-plugins add bundle-size --yes
```

### Add several plugins

The command takes one plugin. Run it once for each:

```bash
npx @andrewconnell/heft-plugins add stylelint --yes
npx @andrewconnell/heft-plugins add env-validator --yes
npx @andrewconnell/heft-plugins add build-metrics --yes
```

### Use pnpm or yarn

The command installs with npm. In a project that uses another package manager, install the plugin with it first. The command then finds the package in `package.json`, and only changes `config/heft.json`:

```bash
pnpm add --save-dev @andrewconnell/heft-stylelint-plugin
pnpm dlx @andrewconnell/heft-plugins add stylelint
```

### See the change without making it

Run the command without `--yes`, and answer `n`. It prints `Nothing was changed.`

## Troubleshooting

- **`config/heft.json cannot be read: … at line 12, column 5.`** The file is not valid JSON at that place. Often a comma or a bracket is missing on the line before. Fix it and run the command again. To start over, delete the file, and the command creates it
- **`config/heft.json already has a task "lint" …`** The plugin's task needs that name, and your task has it. Rename or remove your task, or add the plugin by hand as its page shows
- **The command says `Nothing to do`, and the plugin does not run.** The file loads the plugin somewhere. Look for its package name in `config/heft.json`, and check the phase that it is in: `heft build` runs only the `build` phase and the phases that it depends on
- **The plugin runs and says that an option is missing.** The command adds plugins without options. Set them next to `pluginPackage`, as the plugin's page shows
- **npm fails with `404`.** The plugin is not on npm yet, or the registry of the project is not `registry.npmjs.org`. Install the package yourself, then run the command again
- **The new lines have another indent than the rest of the file.** The command takes the indent from the first indented line of the file. Format the file with the editor

To undo the command, remove the plugin's entry from `config/heft.json` and run `npm uninstall` with its package. Delete the file if the command created it.

## FAQ

### How do I add a Heft plugin to an SPFx project with one command?

Run `npx @andrewconnell/heft-plugins add <plugin>` in the folder of the SharePoint Framework (SPFx) project, with the name of a plugin such as `stylelint`. The command installs the plugin's package and adds the plugin to `config/heft.json` in the right place. It shows the change and asks first.

### Does the command overwrite my `config/heft.json`?

No. `@andrewconnell/heft-plugins` only adds. It keeps the comments, the order and the layout of the entries, and every value of the file. When the project has no `config/heft.json`, it creates one.

### Can I run the command in a script or from an AI agent?

Yes. Add `--yes`, and the command makes the change without asking. Without `--yes`, it stops where nobody can answer the question.

### Does the command work with pnpm or yarn?

Yes, in two steps. The command installs with npm, so install the plugin with your package manager first. The command then finds the package in `package.json`, and only changes `config/heft.json`.

## Supported versions

- SPFx 1.22 to 1.24
- Node.js 22.22.2 or later, and 24.15.0 or later. SPFx 1.22 supports Node.js 22 only
