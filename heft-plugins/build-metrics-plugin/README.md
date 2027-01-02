# @andrewconnell/heft-build-metrics-plugin

Records the duration and result of SharePoint Framework builds in a local JSON file.

[Documentation](https://heftplugins.andrewconnell.com/plugins/build-metrics/) · [Runbook for AI agents](https://heftplugins.andrewconnell.com/plugins/build-metrics/llms.txt) · [All plugins](https://heftplugins.andrewconnell.com/)

The build of a SharePoint Framework (SPFx) project prints how long it took, and the next build scrolls that away. This plugin keeps it: each build outside watch mode, with its phases and tasks, how long each one took, and whether it failed. You can then see when builds became slower, and which task did it.

**The file stays on your computer.** The plugin has no network code, never sends anything anywhere, and collects no data for its author. It works without any options, and does not change the build.

## Install

The project must build with Heft, as new projects do from SPFx 1.22 on. A project that builds with gulp cannot use this plugin.

```bash
npm install --save-dev @andrewconnell/heft-build-metrics-plugin
```

## Configure

Add the plugin to `heftPlugins` in `config/heft.json`. A new SPFx project does not have this file, so create it:

```json
{
  "$schema": "https://developer.microsoft.com/json-schemas/heft/v0/heft.schema.json",
  "extends": "@microsoft/spfx-web-build-rig/profiles/default/config/heft.json",
  "heftPlugins": [
    {
      "pluginPackage": "@andrewconnell/heft-build-metrics-plugin"
    }
  ]
}
```

If the file exists, add only the entry in `heftPlugins`, at the top level of the file. It is not a task, so it does not go in `phasesByName`: Heft skips the tasks after one that fails, and this plugin must record that build too.

Then run `npx heft build --clean`. The output has a line such as `[lifecycle:build-metrics-plugin] Recorded this build in temp/build-metrics.json: success, 6.575 s`.

### What is recorded

| Command | In the file |
| --- | --- |
| `heft build`, `heft test`, `heft package-solution` and other commands that run phases, with or without `--production` | One build for each command. `npm run build` in a new project runs two commands, so it adds two |
| The same, when it fails | One build with the result `failure`, and the task that failed |
| The same, cancelled with Ctrl+C | One build with the result `aborted`. A build that is killed is not recorded |
| `heft start`, `heft build-watch` | Nothing. One change in a file makes Heft run several short rounds, and cancel some, so an hour of work would push every real build out of the file |
| `heft clean` | Nothing, and it deletes the file. See below |

A build that fails before its first phase starts, for example because of an error in `config/heft.json`, is not recorded.

To get the time of one `npm run build`, add the `durationMs` of its `test` build to that of the `package-solution` build that follows it. The sum does not have the time that Heft needs to start, which it does twice.

### When the project is cleaned

SPFx's clean deletes every `.json` file directly in `temp`, and the default file is one of them. The plugin reads the file before the clean, and puts it back as soon as the clean is done. The earlier builds stay when you run `heft build --clean`, `npm run build` or `npm start`.

`heft clean`, which is `npm run clean`, does not run plugins. It deletes the default file and the history in it. To keep the history then too, use a subfolder of `temp`, which SPFx's clean leaves alone. See the examples.

## Options

Options go in `options`, next to `pluginPackage`.

| Option | Type | Default | What it does |
| --- | --- | --- | --- |
| `outputFile` | `string` | `"temp/build-metrics.json"` | JSON file to record the builds in, relative to the project folder. It can be outside the project, as `../metrics.json` or a full path. Missing folders are created |
| `history` | `integer` | `50` | Number of builds to keep, 1 or more. The oldest ones are removed first |

An option with the wrong name or type fails the build, and so does a `history` of `0` or `2.5`. To record nothing, remove the plugin.

SPFx projects ignore `temp` in Git, so the default file is not committed. If you choose another folder, choose one that Git ignores and that is not deployed. Do not use `dist` or `release`.

### Format of the file

```text
{
  "version": 1,
  "builds": [
    {
      "startedAt": "2026-12-30T10:44:06.175Z",
      "command": "build",
      "production": false,
      "clean": true,
      "result": "failure",
      "durationMs": 3034,
      "node": "22.24.0",
      "heft": "1.3.2",
      "phases": [
        {
          "name": "build",
          "result": "failure",
          "durationMs": 3032,
          "tasks": [
            { "name": "sass", "result": "success", "durationMs": 100 },
            { "name": "typescript", "result": "failure", "durationMs": 2280 }
          ]
        }
      ]
    }
  ]
}
```

| Field | What it is |
| --- | --- |
| `version` | Version of this format. It changes only when a script that reads the file would break. New fields can come without a new version |
| `builds` | The builds, with the newest one last |
| `startedAt` | When the first phase started, in UTC |
| `command` | The Heft command, without its parameters |
| `production`, `clean` | Whether the command had `--production` and `--clean` |
| `result` | `success`, `failure` or `aborted`. A task can also be `skipped`, which means that it had no work of its own. A task with warnings is a `success` |
| `durationMs` | Milliseconds. For a build, it is the time of all phases, as in Heft's `Finished` line, without the time that Heft needs to start |
| `node`, `heft` | The versions of Node.js and Heft |
| `phases`, `tasks` | The ones that ran. Tasks are in the order in which they finished, and can run at the same time, so their durations do not add up to that of the phase. A task that was blocked by a failure is not in the list |

The file has nothing about you or your computer: no user name, computer name, paths, environment variables, parameter values or error messages. It does have the names of your project's own phases and tasks.

## Examples

Show the builds as a table:

```bash
node -e "console.table(require('./temp/build-metrics.json').builds, ['startedAt', 'command', 'production', 'result', 'durationMs'])"
```

Keep more builds, in a file that `heft clean` does not delete. In `config/heft.json`:

```json
"heftPlugins": [
  {
    "pluginPackage": "@andrewconnell/heft-build-metrics-plugin",
    "options": {
      "outputFile": "temp/metrics/builds.json",
      "history": 500
    }
  }
]
```

## Troubleshooting

- **`Could not write …`** The build cannot write to `outputFile`, and fails. The message has the reason. The plugin tries this before the first phase, so you do not wait for a whole build. If the file becomes impossible to write later, the build fails at the end.
- **`… is not a file that this plugin can add to`** The file is damaged, is something else, or comes from a newer version of this plugin. The build fails, and the plugin does not change the file. Delete it, or choose another `outputFile`.
- **`Builds in watch mode are not recorded.`** This is normal for `heft start` and `heft build-watch`. They still keep the file when they clean.
- **`Plugin undefined specified by task … is not a task plugin`** The entry is in the wrong place. This plugin goes in `heftPlugins`, not in `phasesByName`.
- **The history is gone.** `heft clean` or somebody deleted the file, or it is a new clone of the project. On a build server, every build starts with an empty folder, so keep the file as an artifact or in a cache.
- **Two builds at the same time** in one project are both recorded. The exception is a build that ends in the moment in which another one is starting its clean.
- **A build waits 5 seconds** once, when an earlier one was killed while it wrote the file and left an empty `.lock` folder next to it. The plugin then removes that folder.
- **`… .lock is in the way`** The plugin uses a folder with this name while it writes, and found something that it cannot remove, such as a file. The build fails. Delete what the message names.

## FAQ

### Does the build metrics plugin send build data anywhere?

No. `@andrewconnell/heft-build-metrics-plugin` records each build in a local JSON file, which is `temp/build-metrics.json` by default, and the file stays on your computer. The plugin has no network code, never sends anything anywhere, and collects no data for its author.

The file has no user name, computer name, paths, environment variables, parameter values or error messages. It does have the names of your project's own phases and tasks.

### Does the build metrics plugin record builds in `heft start`?

No. `@andrewconnell/heft-build-metrics-plugin` records nothing for `heft start` and `heft build-watch`. One change in a file makes Heft run several short rounds, and cancel some, so an hour of work would push every real build out of the file.

### Why does one `npm run build` add two builds to the build metrics file?

`@andrewconnell/heft-build-metrics-plugin` records one build for each Heft command, and `npm run build` in a new SPFx project runs two commands. To get the time of one `npm run build`, add the `durationMs` of its `test` build to that of the `package-solution` build that follows it.

### Does the build metrics plugin record a build that fails?

Yes. `@andrewconnell/heft-build-metrics-plugin` records a failed build with the result `failure` and the task that failed, and a build cancelled with Ctrl+C with the result `aborted`. That is why the plugin goes in `heftPlugins` and is not a task: Heft skips the tasks after one that fails.

A build that is killed is not recorded. Neither is a build that fails before its first phase starts, for example because of an error in `config/heft.json`.

### Does a clean build delete the build metrics history?

Not with `heft build --clean`, `npm run build` or `npm start`. SPFx's clean deletes every `.json` file directly in `temp`, so `@andrewconnell/heft-build-metrics-plugin` reads the file before the clean and puts it back as soon as the clean is done.

`heft clean`, which is `npm run clean`, does not run plugins, so it deletes the default file and the history in it. To keep the history then too, set `outputFile` to a file in a subfolder of `temp`.

## Supported versions

- SPFx 1.22 to 1.24
- Node.js 22.22.2 or later, and 24.15.0 or later. SPFx 1.22 supports Node.js 22 only
