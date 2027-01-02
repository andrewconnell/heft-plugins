# @andrewconnell/heft-spfx-doctor-plugin

Finds common package, bundle and Sass problems in a SharePoint Framework build.

[Documentation](https://heftplugins.andrewconnell.com/plugins/spfx-doctor/) · [Runbook for AI agents](https://heftplugins.andrewconnell.com/plugins/spfx-doctor/llms.txt) · [All plugins](https://heftplugins.andrewconnell.com/)

Some problems in a SharePoint Framework (SPFx) project do not fail a build. The solution gets slow or breaks in the page, and the reason is hard to find: a second copy of a library in the bundle, a version of React that the installed SPFx does not accept, or styles that are not a CSS module. This plugin looks for a small set of these problems in every build, and says how to fix each one. A new project from the SPFx generator has no findings. The plugin works without any options, does not change the bundle, uses no network and collects no data.

## Install

The project must build with Heft, as new projects do from SPFx 1.22 on. A project that builds with gulp cannot use this plugin.

```bash
npm install --save-dev @andrewconnell/heft-spfx-doctor-plugin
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
        "spfx-doctor": {
          "taskPlugin": {
            "pluginPackage": "@andrewconnell/heft-spfx-doctor-plugin"
          }
        }
      }
    }
  }
}
```

If the file exists, add only the `spfx-doctor` task to `phasesByName.build.tasksByName`.

Then run `npx heft build --clean`. In a project without findings, the output has these lines:

```text
[build:spfx-doctor] Checked the packages and 1 Sass file: no findings
[build:spfx-doctor] Checked 1 bundle: no findings
```

The plugin runs in development and production builds. In `heft start` and `heft build-watch` it checks the packages and Sass files again when a `.scss` file in `src` or `package.json` changes, and the bundle when webpack makes a new one. Start them again after you install packages.

## Options

Options go in `options`, next to `pluginPackage`.

| Option | Type | Default | What it does |
| --- | --- | --- | --- |
| `strict` | `boolean` | `false` | Fails the build when there is a finding that is not in `ignore`. Without it, findings are only reported |
| `ignore` | `string[]` | `[]` | IDs of findings to leave out, from the table below |

An option with the wrong name or type fails the build, and so does an ID in `ignore` that does not exist.

### Findings

| ID | What is wrong | How to fix it |
| --- | --- | --- |
| `spfx-version-mismatch` | The SPFx packages in `package.json`, such as `@microsoft/sp-webpart-base` and `@microsoft/spfx-web-build-rig`, are not all installed in the same version. Microsoft releases them together. Packages with their own versions, such as `@microsoft/spfx-cli`, do not count | Give all of them the same version, and install again |
| `unsupported-package-version` | A package in your `package.json` does not fit what the installed SPFx packages ask for, such as React 18 with SPFx 1.22. SharePoint loads its own React, so the code runs on another version than you built with. Not every wrong React is found: see [below](#what-it-does-not-report) | Install a version that fits. The message has the range, and Microsoft's [compatibility table](https://learn.microsoft.com/sharepoint/dev/spfx/compatibility) has the exact version of React |
| `unsupported-node-version` | The build runs on a version of Node.js that the installed SPFx packages do not support | Build with a version that fits. The message has the range |
| `sass-import` | A `.scss` file in `src` uses `@import`. Sass has deprecated it and will remove it, and SPFx hides that warning. Only for projects with Sass 1.80 or later, such as SPFx 1.24 | Use `@use` or `@forward`. See [Sass's guide](https://sass-lang.com/documentation/breaking-changes/import/) |
| `sass-not-module` | Code has `import styles from './Box.scss'`, and the file is not a `.module.scss`. TypeScript accepts `styles.box`, but the import is empty in the page and the styles are global | Rename the file to `Box.module.scss`. For global styles, use `import './Box.scss'` |
| `bundled-external` | The bundle has its own copy of a library that SharePoint loads separately, such as React or `@microsoft/sp-core-library`. The usual reason is an import of a file in the package, such as `@microsoft/sp-core-library/lib/Guid` | Import from the package itself. For React, check that nothing changes webpack's `externals` |
| `duplicate-package` | One bundle has two copies of a package. The message has the version and size of each copy, and what imports it | `npm ls <package>` shows why. Update the package that needs the older version, or use `overrides`: see [Join two copies of a package](#join-two-copies-of-a-package). For copies of the same version, try `npm dedupe`. It cannot always join them |
| `whole-lodash` | Your code imports from `lodash`, which puts all of it in the bundle | Import from `@microsoft/sp-lodash-subset` if it has the function. It has only some of them: `pick`, for example, is missing. Or import one function: `import pick from 'lodash/pick'` |

The plugin has no list of versions. It compares what is installed with what the installed SPFx packages ask for, so it does not get old when a new SPFx version comes out.

Sizes are before webpack makes the code smaller.

### What it does not report

- A React that the installed SPFx accepts, and that is not the one in SharePoint. The packages of SPFx 1.24 accept React 17 and 18, so React 17.0.1 gives no finding there, although SharePoint has 18.3.1. On SPFx 1.22 they accept only 17.0.1. Compare your version with Microsoft's [compatibility table](https://learn.microsoft.com/sharepoint/dev/spfx/compatibility)
- An SPFx package of version 1.15 or earlier that was left behind in an update. It looks the same as packages that Microsoft no longer releases, such as `@microsoft/sp-polyfills`
- A package that a library ships inside its own files, as `@microsoft/teams-js` does with `uuid`. It counts as part of the library
- A second copy of `tslib` or `@microsoft/load-themed-styles`. SPFx pins its own versions of these small packages, so a project cannot always avoid it
- Two versions of a package in two different bundles. No bundle has both
- Files of React that are not the library itself, such as `react-dom/server` and `react/jsx-runtime`. SharePoint does not supply `react-dom/server`
- All of lodash when only a library imports it. You cannot change that import
- Styles that you import without a name, as in `import './global.scss'`
- Deprecated Sass other than `@import`, such as `darken()`. SPFx hides those warnings too
- The version of TypeScript. The build and the linter have their own messages for it

## Examples

Fail the build of a project that has no findings now, so that it stays that way. In `config/heft.json`:

```json
"taskPlugin": {
  "pluginPackage": "@andrewconnell/heft-spfx-doctor-plugin",
  "options": {
    "strict": true
  }
}
```

Do the same, and accept one kind of finding that you cannot fix yet:

```json
"options": {
  "strict": true,
  "ignore": ["duplicate-package"]
}
```

`ignore` leaves out every finding with that ID, and the output says how many. Remove it when the problem is gone.

### Join two copies of a package

First run `npm ls <package>`, and check that everything in the list works with the version that you want. Then add it to `overrides` in `package.json`, and keep what SPFx has there. If the package is in your own `dependencies` or `devDependencies`, npm accepts only that version, which you write as `$` and the name:

```json
"overrides": {
  "@fluentui/react": "$@fluentui/react"
}
```

If only other packages need it, write the version:

```json
"overrides": {
  "@pnp/sp": "4.23.0"
}
```

Then run `npm update <package>`. `npm install` can say `up to date` and change nothing, because the lockfile still has both copies. Build again, and test the parts of the solution that use the package.

## Troubleshooting

- **A line that starts with an ID, such as `duplicate-package: …`:** a finding. The line ends with the fix, and the table above has more.
- **`SPFx doctor, with the "strict" option: …`** The same finding, and it failed the build because `strict` is on. For findings in the bundle, the line starts with `[build:webpack]`, because webpack's task reports it.
- **`The "ignore" option has an unknown ID …`** The message lists the IDs. Fix the one in `config/heft.json`.
- **`The bundle is not checked: this phase has no webpack task …`** The build passes. Move the task to the phase that runs webpack, which is `build` in SPFx projects.
- **`The bundles are not checked: webpack has errors`** Fix the errors of webpack first.
- **No line about the bundle:** SPFx has no webpack config for this project, or a task before webpack failed. Fix the first error, or check `config/config.json`.
- **`Could not check …`** The check itself failed, and the message has the reason. With `strict` this fails the build, because nothing was checked.
- **Webpack warns `export 'default' … was not found in './Box.scss'`:** the same problem as `sass-not-module`.

## FAQ

### Does the SPFx doctor plugin fail the build when it finds a problem?

Not by default. Without options, `@andrewconnell/heft-spfx-doctor-plugin` only reports its findings, and the build passes. With the `strict` option, a finding that is not in `ignore` fails the build.

### What does the SPFx doctor plugin check in a SharePoint Framework project?

`@andrewconnell/heft-spfx-doctor-plugin` looks for a small set of package, bundle and Sass problems that do not fail a build. It finds SPFx packages that are not all installed in the same version, versions of packages and of Node.js that the installed SPFx does not support, and `.scss` files that use `@import` or are imported as a module without being a `.module.scss`.

In the bundle, it finds a copy of a library that SharePoint loads separately, two copies of one package, and all of `lodash` when your code imports from `lodash`. A new project from the SPFx generator has no findings.

### Does the SPFx doctor plugin change the bundle or use the network?

No. `@andrewconnell/heft-spfx-doctor-plugin` does not change the bundle, uses no network and collects no data. It works without any options.

### Does the SPFx doctor plugin need an update for each new SPFx version?

`@andrewconnell/heft-spfx-doctor-plugin` has no list of versions. It compares what is installed with what the installed SPFx packages ask for, so it does not get old when a new SPFx version comes out.

### Does the SPFx doctor plugin run in heft start and in watch mode?

Yes. `@andrewconnell/heft-spfx-doctor-plugin` runs in development and production builds. In `heft start` and `heft build-watch`, it checks the packages and Sass files again when a `.scss` file in `src` or `package.json` changes, and the bundle when webpack makes a new one. Start them again after you install packages.

## Supported versions

- SPFx 1.22 to 1.24
- Node.js 22.22.2 or later in 22.x, and 24.15.0 or later in 24.x. SPFx 1.22 supports Node.js 22 only

SPFx 1.24 also supports Node.js 26, and Microsoft recommends it. The plugin is not tested on it yet
