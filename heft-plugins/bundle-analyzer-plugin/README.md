# @andrewconnell/heft-bundle-analyzer-plugin

Writes an HTML report of what is in the bundles of a SharePoint Framework build.

[Documentation](https://heftplugins.andrewconnell.com/plugins/bundle-analyzer/) · [Runbook for AI agents](https://heftplugins.andrewconnell.com/plugins/bundle-analyzer/llms.txt) · [All plugins](https://heftplugins.andrewconnell.com/)

A web part gets slow to load when a large library ends up in its bundle, and the SharePoint Framework (SPFx) build does not show that. This plugin writes a report with a map of every module in every bundle, and its size. It uses [webpack-bundle-analyzer](https://github.com/webpack/webpack-bundle-analyzer), and works without any options.

It only writes a file. It never opens a browser or starts a server, also not in watch mode, and it collects no data.

## Install

The project must build with Heft, as new projects do from SPFx 1.22 on. A project that builds with gulp cannot use this plugin.

```bash
npm install --save-dev @andrewconnell/heft-bundle-analyzer-plugin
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
        "bundle-analyzer": {
          "taskPlugin": {
            "pluginPackage": "@andrewconnell/heft-bundle-analyzer-plugin"
          }
        }
      }
    }
  }
}
```

If the file exists, add only the `bundle-analyzer` task to `phasesByName.build.tasksByName`.

Then run `npx heft build --clean --production`. The output has the line `[build:bundle-analyzer] Wrote temp/bundle-analyzer/report.html`. Open that file in a browser. It has everything in it, so it works offline, and you can send it to somebody. It shows the names and sizes of the bundles, the names, folders and sizes of the modules in them, the names of the libraries they load, the time of the build and, when npm or npx started the build, the project's name from `package.json`. It does not contain your code.

### Read the report

Each block is a module or a folder, and its area is its size. The menu on the left switches between three sizes:

| Size | What it is |
| --- | --- |
| Stat | The source, before it is minified |
| Parsed | The code in the bundle, as the browser runs it |
| Gzipped | The same code compressed, which is close to what the browser downloads |

A production build merges many modules into one, which the report shows as `… + 6 modules (concatenated)`. The sizes of the modules inside it are estimates.

Libraries that SPFx loads separately, such as React, are not in your bundle. The report shows each one as a block of 42 bytes, which is only the reference to it. The report leaves out images and other files that are not JavaScript.

## Options

Options go in `options`, next to `pluginPackage`.

| Option | Type | Default | What it does |
| --- | --- | --- | --- |
| `outputFile` | `string` | `"temp/bundle-analyzer/report.html"` | File to write the report to, relative to the project folder. It must end in `.html`. It can be outside the project, as `../reports/web-part.html` or a full path |
| `runIn` | `"production"`, `"development"`, `"all"` or `"none"` | `"production"` | The builds that write a report. A production build is one with `--production`. With `"none"`, no build does |

An option with the wrong name, type or value fails the build.

The report has the names and folders of your source files. SPFx projects ignore `temp` in Git, so the default file is not committed. If you set `outputFile`, choose a place that Git ignores and that is not deployed. Do not use `dist` or `release`.

### When it writes a report

| Build | What happens |
| --- | --- |
| `heft build --production` | Writes a report, unless `runIn` is `"development"` or `"none"` |
| `heft build` | Writes a report only when `runIn` is `"development"` or `"all"`. Otherwise it says why there is none |
| `heft build-watch`, `heft start` | The same, for each change that changes the bundles. Reload the page to see the new report |
| A build with errors before webpack has written the bundles | Writes no report, and says so. A normal build also has removed the old one by then. Watch mode keeps the report of the last good round |
| A build that fails after webpack has written the bundles, such as for a bundle that is over a size limit of webpack or of another plugin | Writes a report |

`heft start` opens the SharePoint workbench in a browser. SPFx does that and not this plugin. `heft start --nobrowser` turns it off.

### Several bundles or webpack configs

All the bundles in `config/config.json` are in one report.

SPFx makes one webpack config. If another plugin turns it into a list of configs, each config has its own report, so that none replaces another. The file name gets the config's place in the list, and its `name` if it has one: `report.1-client.html`, `report.2.html`.

## Examples

Write a report in every build, to a file of your choice. In `config/heft.json`:

```json
"taskPlugin": {
  "pluginPackage": "@andrewconnell/heft-bundle-analyzer-plugin",
  "options": {
    "outputFile": "temp/reports/bundles.html",
    "runIn": "all"
  }
}
```

Compare the bundles before and after a change:

```bash
npx heft build --clean --production
cp temp/bundle-analyzer/report.html temp/before.html
# make the change
npx heft build --clean --production
```

Then open `temp/before.html` and `temp/bundle-analyzer/report.html` next to each other.

## Troubleshooting

- **`No report: this is a development build …`** The build passes. Add `--production`, or set `runIn` to `"all"`.
- **`No report: the "runIn" option is "none"`** The build passes. Remove `runIn`, or set it to the builds that need a report.
- **`No report: this phase has no webpack task …`** The build passes. Move the task to the phase that runs webpack, which is `build` in SPFx projects.
- **`#/runIn must be equal to one of the allowed values`, `#/outputFile must match pattern`** The option has a wrong value. See [Options](#options).
- **`Could not write …`** The build cannot write to `outputFile`. The message has the reason, such as a folder with the name of the file. It fails the `webpack` task, so it starts with `[build:webpack]`.
- **`Error parsing bundle asset …`, `No bundles were parsed …`** The build passes. The report has only the Stat sizes for these bundles. This happens when something changes or moves the bundles after webpack wrote them.
- **`Did not write …: webpack has errors`** Fix the errors that the `webpack` task reports.
- **`Did not write …: webpack-bundle-analyzer could not read the bundles`** The build passes. The line before it has the reason.
- **A `hot-update.js` bundle in the report:** `heft start` adds it after a change. It is not in a production build.
- **An old report stays** when the build fails before it gets to webpack, such as on a TypeScript error, and when you change `outputFile` or `runIn`. `heft clean` does not remove it. Delete the file.

The plugin works next to SPFx's `--emit-stats` parameter, and next to an analyzer that you added in `config/spfx-customize-webpack.js`. Remove your own if you no longer need it, and give the two different files if you keep it.

## FAQ

### How is the bundle analyzer plugin different from adding webpack-bundle-analyzer myself?

`@andrewconnell/heft-bundle-analyzer-plugin` uses [webpack-bundle-analyzer](https://github.com/webpack/webpack-bundle-analyzer), and adds it to the SPFx build as a task in `config/heft.json`, without any options. It only writes an HTML file. It never opens a browser or starts a server, also not in watch mode.

The plugin works next to SPFx's `--emit-stats` parameter, and next to an analyzer that you added in `config/spfx-customize-webpack.js`.

### Does the bundle analyzer plugin write a report in development builds and in `heft start`?

Not by default. `@andrewconnell/heft-bundle-analyzer-plugin` writes a report only in a production build, which is one with `--production`. Set the `runIn` option to `"development"` or `"all"` to get a report from `heft build`, and from `heft build-watch` and `heft start` for each change that changes the bundles.

### Does the bundle analyzer report contain my source code?

No. The report of `@andrewconnell/heft-bundle-analyzer-plugin` does not contain your code. It shows the names and sizes of the bundles, the names, folders and sizes of the modules in them, the names of the libraries they load, and the time of the build.

The report is one HTML file with everything in it, so it works offline, and you can send it to somebody.

### Why does the bundle analyzer report show React as a block of 42 bytes?

Libraries that SPFx loads separately, such as React, are not in your bundle. The report of `@andrewconnell/heft-bundle-analyzer-plugin` shows each one as a block of 42 bytes, which is only the reference to it.

## Supported versions

- SPFx 1.22 to 1.24
- Node.js 22.22.2 or later, and 24.15.0 or later. SPFx 1.22 supports Node.js 22 only
