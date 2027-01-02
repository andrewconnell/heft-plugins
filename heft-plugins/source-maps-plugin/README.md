# @andrewconnell/heft-source-maps-plugin

Creates source maps for production builds of SharePoint Framework projects, and can add them to the package.

[Documentation](https://heftplugins.andrewconnell.com/plugins/source-maps/) · [Runbook for AI agents](https://heftplugins.andrewconnell.com/plugins/source-maps/llms.txt) · [All plugins](https://heftplugins.andrewconnell.com/)

Production builds of SharePoint Framework (SPFx) projects have no source maps, so an error in a deployed web part shows a position in minified code. This plugin turns on the maps that SPFx can create, but has no setting for. With them, the browser and error reports can show your TypeScript. It collects no data.

**Source maps contain your source code.** Without options, they stay in `dist` on the computer that builds. Read [Who can read the source code](#who-can-read-the-source-code) before you turn on an option.

**If you update from 0.1.0** and the project has its own `css-loader` rule, your deployed bundles can contain the source of your style sheets. Read [If the project uses `css-loader`](#if-the-project-uses-css-loader).

## Install

The project must build with Heft, as new projects do from SPFx 1.22 on. A project that builds with gulp cannot use this plugin.

```bash
npm install --save-dev @andrewconnell/heft-source-maps-plugin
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
        "source-maps": {
          "taskPlugin": {
            "pluginPackage": "@andrewconnell/heft-source-maps-plugin"
          }
        }
      }
    }
  }
}
```

If the file exists, add only the `source-maps` task to `phasesByName.build.tasksByName`.

Then run `npx heft build --clean --production`. The output has the line `[build:source-maps] Created source maps in dist: 1. The bundles do not point to them.` The number is the number of bundles, and each one has a map next to it, such as `hello-world-web-part_88f7….js.map`.

| Build | What the plugin does |
| --- | --- |
| `heft build --production` | Creates the maps in `dist`. Fails if a bundle contains [its map](#if-the-project-sets-devtool), or [the map of a style sheet](#if-the-project-uses-css-loader) |
| `heft build`, `heft build-watch`, `heft start` | Nothing. SPFx creates maps in development builds itself |
| `heft start --production` | Creates the maps, and points the bundles to them on the dev server. `sourceMappingUrl` is not used. Fails for the same bundles as `heft build --production` |
| `heft package-solution --production` | Adds the maps to the package, if `includeInPackage` is on for [a second task](#add-the-maps-to-the-package) |

In production builds, SPFx leaves the maps out of the `release` folder, and the plugin keeps it that way, because `heft deploy-azure-storage` publishes `release/assets`. In development builds, SPFx copies its maps there. **Before you deploy, always build with `--clean --production`,** so that `release/assets` has no maps of an earlier development build.

## Options

Options go in `options`, next to `pluginPackage`. Each one belongs to the task of one phase, because `heft build` and `heft package-solution` are separate commands.

| Option | Type | Default | What it does |
| --- | --- | --- | --- |
| `sourceMappingUrl` | `string` | none | For the task in the `build` phase. The `http` or `https` address of the folder that you publish the source maps to. The bundles of a production build then point to their maps in that folder. Without it, they do not point to a map, unless the project sets webpack's `devtool` to `source-map` |
| `includeInPackage` | `boolean` | `false` | For the task in the `package-solution` phase. Whether to add the source maps to the `.sppkg` file, next to the bundles |

An option with the wrong name or type fails the build, and so does an option on the task of the other phase.

### Where the bundles point to

A browser finds a map through a comment in the last line of the bundle, `//# sourceMappingURL=…`:

| Setup | The comment |
| --- | --- |
| No options | None, unless the project [sets `devtool`](#if-the-project-sets-devtool). Browsers do not look for a map, and users see no failed requests |
| `sourceMappingUrl` | The address of the folder and the name of the map: `https://maps.example.com/my-solution/hello-world-web-part_88f7….js.map` |
| `includeInPackage` | The name of the map, which is next to the bundle. Only the bundles in the package get this comment, and those in `dist` and `release` do not |
| Both | The address from `sourceMappingUrl` |

**With `sourceMappingUrl`, you publish the maps.** The plugin does not upload them. Until the `.map` files from `dist` are in that folder, the bundles point to files that nobody can load. The web parts work, but the browser's developer tools show a warning.

The address must not have a user name, a password, or a `?` with a token, because everyone who uses the solution can read it.

### If the project sets `devtool`

`config/spfx-customize-webpack.js` or a file in `config/webpack-patch.json` can set webpack's `devtool`. **The plugin makes such a setting take effect in production builds.** Without the plugin, SPFx's minifier drops the maps, so settings such as `source-map` and `inline-source-map` change nothing in what you deploy. With it, the minifier keeps them:

| `devtool` | Production builds with the plugin |
| --- | --- |
| `inline-source-map`, `eval-source-map` and others that put the map in the bundle | The build fails and writes no bundles, because everyone who can load them could read the map: the names and paths of your files, and with most settings your source code. `eval-source-map` puts it there without the plugin too |
| `source-map` | The build passes. The bundles in `dist` and `release` point to a map next to them, which SPFx does not deploy, so developer tools show a failed request. `sourceMappingUrl` replaces the comment |
| `false` | There are no maps. The build passes with a warning, also when `sourceMappingUrl` is set |
| `eval` | As with `false`. The bundles contain the compiled code with its comments, not minified. That is so without the plugin too |

**After a failed build, run `npx heft build --clean --production` again, and do not package or deploy before it passes.** Without `--clean`, `release` can still have the bundles of an earlier build. `--clean` does not delete `sharepoint/solution`, so a package of an earlier build is still there: create the package again after the build passes. Watch mode reads these files only when it starts, so stop it and start it again after you change them.

The plugin looks only at the bundles that webpack builds. It does not check or change a file that the project copies to `dist`, such as with `copy-webpack-plugin`, also when that file contains a map of its own.

Remove the `devtool` setting before you install the plugin, which needs none. If you want it in development builds, set it only when `config.mode` is not `production`. The plugin does not check development builds: never deploy one.

### If the project uses `css-loader`

SPFx handles the style sheets of a standard project itself, and they are not affected. If the project adds its own rule with `css-loader`, such as for `.pcss` files, that loader writes a map into the code of the bundle when webpack creates source maps, which this plugin turns on. That map has the full text of the style sheet. Set `sourceMap` to `false` for each `css-loader`, in `config/spfx-customize-webpack.js` or the webpack patch:

```js
config.module.rules.push({
  test: /\.pcss$/,
  use: [{ loader: 'css-loader', options: { sourceMap: false } }]
});
```

The plugin searches the bundles that webpack builds for such maps in production builds:

| The map is from | What the plugin does |
| --- | --- |
| Your project, or the plugin cannot tell | The build fails, names the bundle, and writes no bundles |
| Packages in `node_modules` only | The build passes with a warning that names the bundle |

**Version 0.1.0 did not find these maps.** If you used it with your own `css-loader` rule, your deployed bundles can contain the source of your style sheets. Update the plugin, set `sourceMap` to `false`, build with `--clean --production`, and package and deploy again. If you host the bundles yourself, such as on a CDN, delete the old files there too.

The plugin finds a map that is an object of fixed values in the code, or JSON in a string, with the source code in `sourcesContent`. It does not find a map in another form, such as one that is compressed or that the code puts together when it runs.

## Who can read the source code

A map has the full text of your TypeScript files with their comments, your compiled styles, and the paths of the files in the project.

| Where the maps are | Who can read them |
| --- | --- |
| `dist` only, the default | Those who can read the build's files. Do not publish the whole `dist` folder |
| At `sourceMappingUrl` | Everyone who can open that address, which is in every bundle. Limit who can open it, for example to your company's network |
| In the package | Those who get the `.sppkg` file, and everyone who can load the bundles after it is deployed |

**In a package, that can be everyone on the internet.** SharePoint Online serves the files of a deployed package from the `ClientSideAssets` library. If the tenant uses the [public Microsoft 365 CDN](https://learn.microsoft.com/microsoft-365/networking/use-microsoft-365-cdn-with-spo), that library is one of its default origins, `.map` is one of its default file types, and it needs no sign-in. Do not use `includeInPackage` for code that must stay private, or in packages that you give or sell to others.

## Examples

### Publish the maps to your own server

```json
"taskPlugin": {
  "pluginPackage": "@andrewconnell/heft-source-maps-plugin",
  "options": {
    "sourceMappingUrl": "https://maps.example.com/my-solution/"
  }
}
```

After each production build, copy `dist/*.map` to that folder. Keep the maps of older versions there: the names have a hash, so they do not replace each other.

### Add the maps to the package

Keep the task in the `build` phase, and add one to the `package-solution` phase:

```json
"phasesByName": {
  "build": {
    "tasksByName": {
      "source-maps": {
        "taskPlugin": {
          "pluginPackage": "@andrewconnell/heft-source-maps-plugin"
        }
      }
    }
  },
  "package-solution": {
    "tasksByName": {
      "source-maps": {
        "taskDependencies": ["package-solution"],
        "taskPlugin": {
          "pluginPackage": "@andrewconnell/heft-source-maps-plugin",
          "options": {
            "includeInPackage": true
          }
        }
      }
    }
  }
}
```

`taskDependencies` is required, because the task changes the package after SPFx wrote it. Then run `npx heft build --clean --production` and `npx heft package-solution --production`, which `npm run build` does in a new project. The output has a line that starts with `[package-solution:source-maps] Added source maps to sharepoint/solution/`.

The package gets larger, because a map is often several times the size of its bundle. The copy in `sharepoint/solution/debug` does not get the maps.

This task adds every map that has the name of a file in the package and is in `dist`. If the project copies a script and its `.map` file there, the package gets that map too, and the script gets a comment if it has none, because the map is then next to it.

### Use a map without publishing it

With no options, open the bundle in the Sources panel of the developer tools in Edge or Chrome, right-click in the code, select **Add source map**, and enter the address of the `.map` file on your computer, such as `file:///…/dist/hello-world-web-part_88f7….js.map`. Use the map of the same build: the file names must match.

## Troubleshooting

- **`The "sourceMappingUrl" option …`** The address is not one that the plugin can use. The message has the reason.
- **`The "includeInPackage" option does nothing in the phase that runs webpack`,** or **`The "sourceMappingUrl" option does nothing in a phase without webpack`:** Move the option to the task of the other phase.
- **`The "includeInPackage" option is on, and there are no source maps`:** The `build` phase has no `source-maps` task, or the last build was not a production build, or this version of SPFx is not [supported](#supported-versions). The build fails, but the package that SPFx wrote is still there, without maps.
- **`The "includeInPackage" option is on, and … has no bundles`:** `includeClientSideAssets` is `false` in `config/package-solution.json`, so SPFx leaves the bundles out. Publish the maps where your bundles are, or use `sourceMappingUrl`.
- **`SPFx did not write … before this task ran`:** `taskDependencies` is missing, or SPFx's own task failed. Its messages are above.
- **`Could not add the source maps to …`** The package is not one that the plugin can change. The message has the reason.
- **`Added no source maps: SPFx packs the bundles only with --production`:** The build passes. Add `--production` to `heft package-solution`.
- **`Files without a source map: …`** The build passes. SPFx creates no maps for the files with localized strings, such as `HelloWorldWebPartStrings_en-us_….js`, because they have no code. If a bundle with code is in the list, it has no map: `dist` or `release` has files of different builds, or the `build` phase has no `source-maps` task. Add the task, run `npx heft build --clean --production`, and package again.
- **`Webpack created no source maps`:** The build passes, also with `sourceMappingUrl`. `config/spfx-customize-webpack.js` or a webpack patch changes `devtool`: remove that change. If nothing changes it, this version of SPFx is not [supported](#supported-versions).
- **`The bundles point to the maps next to them, because …`** The project [sets `devtool` itself](#if-the-project-sets-devtool), or adds a webpack plugin that does this. The message says which. Users can see failed requests for maps in the developer tools. Remove it, or set `sourceMappingUrl`.
- **`These bundles contain their source map …`** The build fails and writes no bundles. The message has the cause: the project's `devtool` setting, or a webpack plugin that the project adds. Remove it from `config/spfx-customize-webpack.js` or the webpack patch, or [use it only in development builds](#if-the-project-sets-devtool). Then build again with `--clean`, and do not package or deploy before the build passes. If watch mode runs, start it again.
- **`These bundles contain the source map of a module …`** The build fails and writes no bundles. Set `sourceMap` to `false` in the options of [`css-loader`](#if-the-project-uses-css-loader). If your code imports a map as a file, such as a `.json` file, load it at run time instead. Then build again with `--clean`, and do not package or deploy before the build passes.
- **`These bundles contain a source map of a library …`** The build passes. The map has only code of packages in `node_modules`. If a `css-loader` rule of the project handles their style sheets, `sourceMap` set to `false` leaves the map out. If the package itself contains the map, you can ignore the warning.
- **`Changed nothing: SPFx creates source maps in development builds`:** This is normal without `--production`.
- **`Nothing to do …`** The task is in a phase where it has nothing to change. The message says where it belongs.
- **The browser still uses the old address after you change `sourceMappingUrl`.** The hash in a bundle's name does not depend on it, so the browser or the CDN can have the old bundle. Change the code or clear the cache.

## FAQ

### Does SharePoint Framework create source maps in production builds?

No. Production builds of SPFx projects have no source maps, so an error in a deployed web part shows a position in minified code. `@andrewconnell/heft-source-maps-plugin` turns on the maps that SPFx can create, but has no setting for.

### Are the source maps deployed with my SPFx solution?

Not without options. `@andrewconnell/heft-source-maps-plugin` creates the maps in `dist` on the computer that builds, and the bundles do not point to them. In production builds, SPFx leaves the maps out of the `release` folder, and the plugin keeps it that way.

### Does the source maps plugin change development builds or heft start?

No. In `heft build`, `heft build-watch` and `heft start`, `@andrewconnell/heft-source-maps-plugin` does nothing, because SPFx creates maps in development builds itself. In `heft start --production`, it creates the maps and points the bundles to them on the dev server.

### Does the source maps plugin upload the maps when I set sourceMappingUrl?

No. With `sourceMappingUrl`, the bundles of a production build point to their maps in that folder, and you publish the maps. Until the `.map` files from `dist` are in that folder, the bundles point to files that nobody can load. The web parts work, but the browser's developer tools show a warning.

### Who can read the source maps when they are in the .sppkg file?

With `includeInPackage` of `@andrewconnell/heft-source-maps-plugin`, those who get the `.sppkg` file can read the maps, and so can everyone who can load the bundles after it is deployed. If the tenant uses the public Microsoft 365 CDN, that can be everyone on the internet.

Do not use `includeInPackage` for code that must stay private, or in packages that you give or sell to others.

## Supported versions

- SPFx 1.22 to 1.24
- Node.js 22.22.2 or later, and 24.15.0 or later. SPFx 1.22 supports Node.js 22 only
