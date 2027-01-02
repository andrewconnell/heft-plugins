# @andrewconnell/heft-bundle-size-plugin

Reports the size of each bundle in a SharePoint Framework build, and fails the build over a limit.

[Documentation](https://heftplugins.andrewconnell.com/plugins/bundle-size/) · [Runbook for AI agents](https://heftplugins.andrewconnell.com/plugins/bundle-size/llms.txt) · [All plugins](https://heftplugins.andrewconnell.com/)

One import can double the code that a page must download, and a SharePoint Framework (SPFx) build does not mention it. This plugin prints the size of every bundle in each production build, compares it with sizes that you saved earlier, and fails the build when a bundle is over a limit that you set. It does not change the bundles, works without any options and collects no data.

## Install

The project must build with Heft, as new projects do from SPFx 1.22 on. A project that builds with gulp cannot use this plugin.

```bash
npm install --save-dev @andrewconnell/heft-bundle-size-plugin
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
        "bundle-size": {
          "taskPlugin": {
            "pluginPackage": "@andrewconnell/heft-bundle-size-plugin"
          }
        }
      }
    }
  }
}
```

If the file exists, add only the `bundle-size` task to `phasesByName.build.tasksByName`.

Then run `npx heft build --clean --production`. The output has the size of each bundle in bytes:

```text
[build:bundle-size] Bundle sizes in bytes, production build:
[build:bundle-size]   hello-world-web-part            8,778
[build:bundle-size]   HelloWorldWebPartStrings_en-us    916
```

Without options, the plugin only reports. It never fails the build.

## Options

Options go in `options`, next to `pluginPackage`.

| Option | Type | Default | What it does |
| --- | --- | --- | --- |
| `limits` | `object` | none | The largest size of each bundle: its name in the report, and a whole number of bytes before compression. The build fails when a bundle is larger |
| `baselineFile` | `string` | none | JSON file with the sizes to compare with, relative to the project folder. The first build writes it, and later builds only read it |
| `runIn` | `"production"`, `"development"`, `"all"` or `"none"` | `"production"` | The builds to run in. The others print one line that says they are skipped. `"none"` turns the plugin off |

An option with the wrong name or type fails the build.

### What counts as a bundle

Each `.js`, `.mjs` and `.css` file that webpack writes to `dist` is a bundle of its own, with its own line and its own limit. Images, source maps, license texts and manifests do not count.

| File in `dist` | Name in the report and in `limits` |
| --- | --- |
| `hello-world-web-part_63926ca97d1ec2acd009.js` | `hello-world-web-part` |
| `HelloWorldWebPartStrings_en-us_3bd812ceda191f7235a1db0c41d7c3a7.js` | `HelloWorldWebPartStrings_en-us` |
| `chunk.charts_50f38fbfed741e6a86fa.js` | `chunk.charts` |

- **Names have no hash and no `.js`,** so they stay the same when the content changes. A `.css` file keeps its extension
- **Each language is a separate bundle.** The plugin does not add them up, because a page loads only one
- **A chunk is code that the web part loads later, with `import()`.** Name it, as in `import(/* webpackChunkName: 'charts' */ './charts')`. A chunk without a name gets a number, such as `chunk.393`, which can change with the code and is different in development builds
- **Files with the same name,** which one project rarely has, share a line with their total size. The report then lists the files
- **Libraries that SharePoint provides,** such as React, are not in your bundles and do not count

Sizes are the bytes of the file, before the server compresses it. A browser downloads less than that. Compressed sizes are not used, because they differ between Node.js versions.

### Limits

`250000` means 250,000 bytes. A bundle that is exactly at its limit passes. Bundles without a limit are only reported.

A limit for a name that the build does not have fails the build, and the message lists the names. Otherwise a typo, or a bundle with a new name, would turn the limit off and nobody would notice. A build with `--locales` has the files of some languages only, so there it is a line in the report.

A development build is not minified, and its bundles are several times larger. A limit applies to every kind of build that `runIn` allows, so with `"all"` it must fit the larger one.

### The baseline

1. Set `baselineFile`, for example to `"config/bundle-sizes.json"`, and run a production build. The build writes the file, and says so.
1. Commit the file. From now on, each build shows the change from it: `+1,200 (+4.5%)`, `no change`, or `new`. It also names the bundles that are gone.
1. To update it, delete the file, build again, and commit the new one.

A build never changes sizes that are already in the file, so it leaves nothing to commit. The change from the baseline never fails the build. Only `limits` does.

- Production and development sizes have their own part of the file. With `runIn` set to `"all"`, each kind of build adds its part the first time. Run both before you commit
- A build that has errors when the check runs does not save sizes. Neither does a build with `--locales`
- When two first builds run at the same time, the file has the sizes of the one that ends last. If the other was another kind of build, its next build adds its sizes
- Choose a file that Git tracks. In `temp`, `dist` or `lib` the file is not shared, and `--clean` can delete it
- If the file is not in Git, a build server writes a new one each time and has nothing to compare with

### Watch mode

`heft build-watch` checks again after each change that webpack compiles, and prints the report only when a size changed. A bundle over its limit is an error in that round, and watching continues.

`heft start` is never checked, whatever `runIn` says. It adds about 165 KB for the dev server to each web part.

## Examples

Fail a production build over a limit, and show the change from the baseline. In `config/heft.json`:

```json
"taskPlugin": {
  "pluginPackage": "@andrewconnell/heft-bundle-size-plugin",
  "options": {
    "limits": {
      "hello-world-web-part": 250000,
      "chunk.charts": 400000
    },
    "baselineFile": "config/bundle-sizes.json"
  }
}
```

The baseline file:

```json
{
  "production": {
    "HelloWorldWebPartStrings_en-us": 916,
    "chunk.charts": 312400,
    "hello-world-web-part": 201344
  }
}
```

## Troubleshooting

Errors are about the result of webpack, so they start with `[build:webpack]`.

- **`The bundle "…" has … bytes, which is … over its limit …`** Make the bundle smaller, or raise its limit. Common reasons are a whole library where one function is used, and code that could load later with `import()`. The files are still in `dist`, so you can look at them.
- **`The "limits" option … names "…", and this … build has no such bundle`** Copy a name from the list in the message. It has no hash and no `.js`.
- **`Could not read the baseline …`** The file is damaged, for example by a merge conflict. Restore it from Git, or delete it and build again.
- **`Could not write the baseline …`** The build cannot write to `baselineFile`. The message has the reason.
- **`Did not save the baseline …, because this build has …`** Build once without `--locales`, or fix the errors first.
- **`Skipped: this is a … build …`** Set `runIn` if you want to check this kind of build too.
- **`Turned off: the "runIn" option is "none"`** The plugin checks nothing, limits included. Remove `runIn` to check production builds.
- **`Nothing to check: this phase has no webpack task …`** The build passes. Move the task to the phase that runs webpack, which is `build` in SPFx projects.
- **`Did not check the bundle sizes …: a child compilation of webpack has an error …`** A webpack plugin of the project ran a compilation of its own, and it failed. Fix the error at the end of the message. Heft does not report this error, and webpack may not have written all files. With `limits`, the build fails, because the limits were not checked. Without `limits`, this is only a line, and the build can pass.
- **`Did not check the bundle sizes …: webpack did not write the files, and gives no error`** A webpack plugin of the project stopped webpack from writing files. Remove it from this build. With `limits`, the build fails here too.
- **No report, and other errors:** the plugin does not check a build that webpack could not finish. Fix those errors first.

## FAQ

### Does the bundle size plugin fail the SPFx build, or only report?

Without options, `@andrewconnell/heft-bundle-size-plugin` only reports the size of each bundle, and never fails the build. With the `limits` option, the build fails when a bundle is larger than its limit. A bundle that is exactly at its limit passes, and bundles without a limit are only reported.

### Does the bundle size plugin measure compressed or uncompressed sizes?

Uncompressed. The sizes in `@andrewconnell/heft-bundle-size-plugin` are the bytes of the file, before the server compresses it, so a browser downloads less than that. Compressed sizes are not used, because they differ between Node.js versions.

### Does the build fail when a bundle grows past the baseline?

No. With the `baselineFile` option, `@andrewconnell/heft-bundle-size-plugin` shows the change of each bundle from the sizes that the first build saved, such as `+1,200 (+4.5%)`. The change from the baseline never fails the build. Only `limits` does.

### Does the bundle size plugin run in development builds and in `heft start`?

By default, `@andrewconnell/heft-bundle-size-plugin` runs in production builds only, and other builds print one line that says they are skipped. The `runIn` option changes that to `"development"`, `"all"` or `"none"`.

`heft build-watch` checks again after each change that webpack compiles. `heft start` is never checked, whatever `runIn` says.

### Do React and other libraries that SharePoint provides count toward a bundle size limit?

No. Libraries that SharePoint provides, such as React, are not in your bundles, so `@andrewconnell/heft-bundle-size-plugin` does not count them. Each `.js`, `.mjs` and `.css` file that webpack writes to `dist` is a bundle with its own line and its own limit.

## Supported versions

- SPFx 1.22 to 1.24
- Node.js 22.22.2 or later, and 24.15.0 or later. SPFx 1.22 supports Node.js 22 only
