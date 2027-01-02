# @andrewconnell/heft-license-checker-plugin

Reports the license of every production dependency, and fails the build for a license that you do not allow.

[Documentation](https://heftplugins.andrewconnell.com/plugins/license-checker/) · [Runbook for AI agents](https://heftplugins.andrewconnell.com/plugins/license-checker/llms.txt) · [All plugins](https://heftplugins.andrewconnell.com/)

A new SharePoint Framework (SPFx) project installs almost 200 production packages, and each package that you add brings more. This plugin writes the license that each of them names to a JSON file. With a list of allowed licenses, a package with any other license fails the build, so you see it when it comes in and not in a review before the release. The plugin works without any options, uses no network and collects no data.

It compares the texts in `package.json` files. It does not know what a license asks of you, or whether a package names the right one. It is not legal advice.

## Install

The project must build with Heft, as new projects do from SPFx 1.22 on. A project that builds with gulp cannot use this plugin.

```bash
npm install --save-dev @andrewconnell/heft-license-checker-plugin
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
        "license-checker": {
          "taskPlugin": {
            "pluginPackage": "@andrewconnell/heft-license-checker-plugin"
          }
        }
      }
    }
  }
}
```

If the file exists, add only the `license-checker` task to `phasesByName.build.tasksByName`.

Then run `npx heft build --clean`. The output has the licenses, and how many packages have each one:

```text
[build:license-checker] Found 185 production packages: MIT (159), https://aka.ms/spfx/license (17), 0BSD (3), no license (1), …
[build:license-checker] Wrote temp/licenses.json
```

To fail the build for other licenses, set `allowed`. See [Examples](#examples).

The check runs in `heft build`, `heft test` and `heft start`, for development and production. While `heft start` or `heft build-watch` runs, it checks again when `package.json` changes, and when npm, pnpm or Yarn finishes an install in the project folder. If the packages are installed in a folder above the project, start it again after an install.

## Options

Options go in `options`, next to `pluginPackage`.

| Option | Type | Default | What it does |
| --- | --- | --- | --- |
| `allowed` | `string[]` | none | Licenses that production packages can have, one per entry. A package with another license, or with none, fails the build. Without this option, the plugin only writes the report. An empty list fails the build |
| `exceptions` | `string[]` | `[]` | Packages to accept whatever their license is, as `name` or `name@version`. Used only with `allowed` |
| `reportFile` | `string` | `"temp/licenses.json"` | JSON file to write the report to, relative to the project folder. It can be outside the project, as `../licenses.json` or a full path. Missing folders are created. A file with other content is not replaced, and fails the build |

An option with the wrong name or type fails the build.

### Which packages count

The same ones that `npm install --omit=dev` installs: the `dependencies`, `optionalDependencies` and `peerDependencies` of your `package.json`, and everything that those packages need in turn. The plugin reads what is installed, and not the lockfile.

- **`devDependencies` do not count,** unless a production package needs them too. If your code imports a package from `devDependencies`, it is in your bundle and not in the report. Move it to `dependencies`
- **The report is not a list of what is in the bundle.** It has packages that SharePoint supplies, such as `@microsoft/sp-core-library`, and packages that webpack leaves out
- **A package inside another one counts too.** Some packages bring others in their own `node_modules` folder, named in `bundleDependencies` or nowhere. One that is named nowhere counts when its `package.json` has a name and a version
- **An optional dependency that is not installed is left out.** Some are for one operating system only, so the report can differ between computers
- **A peer dependency that is not installed is left out too.** If the package that asks for it does not call it optional, the output names it. The build passes
- **Any other dependency that is not installed,** or whose `package.json` cannot be read, is in `missing` in the report. With `allowed` it fails the build, because its license is not known
- **Code that a package copied into its own files,** outside that `node_modules` folder, counts as part of the package. Its license is not seen
- **Yarn Plug'n'Play is not supported.** The plugin needs a `node_modules` folder

### How licenses are compared

The plugin reads `license` in the `package.json` of each package, or the old `licenses`. When a package has both, only `license` counts, also when they disagree. It does not read license files.

| In the package | When it is allowed |
| --- | --- |
| `MIT` | `allowed` has `MIT`. Upper and lower case are the same |
| `MIT OR GPL-3.0-only` | `allowed` has one of them |
| `MIT AND Zlib` | `allowed` has both |
| `Apache-2.0 WITH LLVM-exception` | `allowed` has exactly `Apache-2.0 WITH LLVM-exception`. `Apache-2.0` is not enough |
| A list, as old packages have: `[{ "type": "MIT" }, { "type": "Apache-2.0" }]` | The same as `MIT OR Apache-2.0`, which is [how npm explains such a list](https://docs.npmjs.com/cli/configuring-npm/package-json#license). An entry without a name is in the report as it is, such as `(MIT OR {"other":1})` |
| Another text, such as `https://aka.ms/spfx/license` or `MIT/X11` | `allowed` has exactly that text |
| `SEE LICENSE IN LICENSE.txt` | Never, because it can be a different license in each package. Use `exceptions` |
| `UNLICENSED`, which means that the author gives no license | `allowed` has `UNLICENSED`. For your own private packages, `exceptions` is safer |
| Nothing | Never. Use `exceptions` |

The plugin does not know that two licenses are related. `GPL-2.0`, `GPL-2.0-only` and `GPL-2.0+` are three entries.

### How exceptions work

- **`raw-loader@0.5.1`** accepts that version only. A new version fails the build again, so that you look at its license again. Use an exact version: a range such as `^0.5.1` fails the build
- **`raw-loader`** accepts every version
- **A wildcard, such as `@microsoft/*`,** fails the build
- **For a package with an alias,** as in `"old": "npm:lodash@3.10.1"`, use its real name, `lodash`
- **An entry that no package needs** does not fail the build. The output names it, so that you can remove it: the package is gone, has another version, or has an allowed license

### Format of the report

```json
{
  "version": 1,
  "packages": [
    {
      "name": "@microsoft/microsoft-graph-client",
      "version": "1.7.2-spfx",
      "license": null,
      "neededBy": ["@microsoft/sp-component-base", "@microsoft/sp-http", "@microsoft/sp-http-msgraph"],
      "result": "exception"
    }
  ],
  "missing": []
}
```

| Field | What it is |
| --- | --- |
| `version` | Version of this format. It changes only when a script that reads the file would break |
| `packages` | One entry for each version of a package, sorted by name |
| `license` | The text from the package, or `null` when it has none |
| `neededBy` | The shortest way to the package, from one of your own dependencies. Empty for a dependency of your own |
| `result` | `allowed`, `exception` or `not-allowed`. Only when the `allowed` option is set |
| `missing` | The dependencies that are not installed, or that cannot be read, with `name` and `neededBy` |

The report has no dates and no paths of your computer. It has the texts of the packages in full, and the output shortens long ones. It changes only when the packages or the options change, so you can commit it: choose a `reportFile` outside `temp`, which SPFx projects ignore in Git.

## Examples

Allow the licenses that a new SPFx project has. This list passes in a new React web part project of SPFx 1.22 and of 1.24:

```json
"taskPlugin": {
  "pluginPackage": "@andrewconnell/heft-license-checker-plugin",
  "options": {
    "allowed": [
      "MIT",
      "ISC",
      "0BSD",
      "Apache-2.0",
      "BSD-2-Clause",
      "BSD-3-Clause",
      "BlueOak-1.0.0",
      "https://aka.ms/spfx/license"
    ],
    "exceptions": ["@microsoft/microsoft-graph-client@1.7.2-spfx"]
  }
}
```

It is a start, and not advice on what to allow. Two entries are special to SPFx:

- **`https://aka.ms/spfx/license`** is what Microsoft's own SPFx packages have in place of a license name. Open it to read the terms
- **`@microsoft/microsoft-graph-client`** comes with SPFx, and names no license in its `package.json`. It has a `LICENSE` file

Keep the report in Git, so that a pull request shows each package that comes in:

```json
"options": {
  "reportFile": "docs/licenses.json"
}
```

## Troubleshooting

- **`The license "…" is not in "allowed": …`** The message names the packages, and what needs them. Add the license to `allowed`, add the package to `exceptions`, or remove what needs it. `npm ls <package>` shows every way to it.
- **`… has no license in its package.json. …`** Read the files in the folder that the message names, such as `LICENSE`. If you accept its license, add the package to `exceptions`.
- **`… is not installed, so its license is not known. …`** Run `npm install`. If you left the package out on purpose, add its name without a version to `exceptions`.
- **`These peer dependencies are not installed, …`** The build passes. Install them if your code needs them: `npm ls` has more.
- **`The "allowed" option is an empty list, …`** Add licenses, or remove the option to only write the report.
- **`The "allowed" option has "MIT OR ISC". …`** Write each license as an entry of its own.
- **`The "allowed" option has "SEE LICENSE IN …", …`** Put the packages in `exceptions`.
- **`The "exceptions" option has "…". …`** Use a name, or a name and an exact version.
- **`No package needs these entries of "exceptions", …`** The build passes. Remove the entries.
- **`The "exceptions" option does nothing, because "allowed" is not set.`** The build passes. Set `allowed`, or remove `exceptions`.
- **`… has other content, and is not replaced. …`** `reportFile` names a file that is not a report of this plugin. Choose another file.
- **`Could not write …`** The build has no access, or a folder has that name.
- **`Could not read node_modules/…/package.json: …`** The build passes without `allowed`, and fails with it. The install is not complete. Delete `node_modules`, and install again.

## FAQ

### Does the license checker plugin fail the SPFx build, or does it only report?

Without options, `@andrewconnell/heft-license-checker-plugin` only writes the license of every production package to `temp/licenses.json`, and the build passes. With the `allowed` option, a production package with another license, or with none, fails the build.

### Which packages does the license checker plugin check?

`@andrewconnell/heft-license-checker-plugin` checks the packages that `npm install --omit=dev` installs: the `dependencies`, `optionalDependencies` and `peerDependencies` of the project's `package.json`, and everything that those packages need in turn. `devDependencies` do not count, unless a production package needs them too.

The plugin reads what is installed in `node_modules`, and not the lockfile. Yarn Plug'n'Play is not supported.

### Does the license checker plugin use the network or collect data?

No. `@andrewconnell/heft-license-checker-plugin` uses no network and collects no data. It reads `license`, or the old `licenses`, in the `package.json` of each installed package, and it does not read license files.

### Does the license checker plugin run in heft start and in watch mode?

Yes. The check of `@andrewconnell/heft-license-checker-plugin` runs in `heft build`, `heft test` and `heft start`, for development and production. While `heft start` or `heft build-watch` runs, it checks again when `package.json` changes, and when npm, pnpm or Yarn finishes an install in the project folder.

### Does the license checker plugin say whether a license is safe to use?

No. `@andrewconnell/heft-license-checker-plugin` compares the texts in `package.json` files with the list in `allowed`. It does not know what a license asks of you, or whether a package names the right one, and it is not legal advice.

## Supported versions

- SPFx 1.22 to 1.24
- Node.js 22.22.2 or later in 22.x, and 24.15.0 or later in 24.x. SPFx 1.22 supports Node.js 22 only

SPFx 1.24 also supports Node.js 26, and Microsoft recommends it. The plugin is not tested on it yet
