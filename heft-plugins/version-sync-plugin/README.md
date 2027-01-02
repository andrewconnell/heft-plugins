# @andrewconnell/heft-version-sync-plugin

Checks that package.json and package-solution.json have the same version in a SharePoint Framework project.

[Documentation](https://heftplugins.andrewconnell.com/plugins/version-sync/) · [Runbook for AI agents](https://heftplugins.andrewconnell.com/plugins/version-sync/llms.txt) · [All plugins](https://heftplugins.andrewconnell.com/)

A SharePoint Framework (SPFx) project has its version in two files. Web parts usually take theirs from `package.json`, and the app catalog shows the one in `config/package-solution.json`. Nothing in SPFx compares them, so it is easy to raise one and forget the other. This plugin stops the build when they differ. It can also write the version for you, from `package.json` or from a Git tag. The plugin collects no data.

## Install

The project must build with Heft, as new projects do from SPFx 1.22 on. A project that builds with gulp cannot use this plugin.

```bash
npm install --save-dev @andrewconnell/heft-version-sync-plugin
```

## Configure

Add the `check-version` phase to `config/heft.json`, and let `build` and `package-solution` depend on it. A new SPFx project does not have this file, so create it:

```json
{
  "$schema": "https://developer.microsoft.com/json-schemas/heft/v0/heft.schema.json",
  "extends": "@microsoft/spfx-web-build-rig/profiles/default/config/heft.json",
  "phasesByName": {
    "check-version": {
      "tasksByName": {
        "version-sync": {
          "taskPlugin": {
            "pluginPackage": "@andrewconnell/heft-version-sync-plugin"
          }
        }
      }
    },
    "build": {
      "phaseDependencies": ["check-version"]
    },
    "package-solution": {
      "phaseDependencies": ["check-version"]
    }
  }
}
```

If the file exists, add the `check-version` phase, and add `"check-version"` to `phaseDependencies` of the `build` and `package-solution` phases. Keep everything else.

The check has a phase of its own because Heft runs the tasks of one phase side by side, and SPFx must not read a version before the check is done. `heft package-solution` does not run the `build` phase, so it needs its own entry.

Then run `npx heft build --clean`. The output has a line that starts with `[check-version:version-sync]`. When the versions match, it says so: `The versions match: 1.2.3 in package.json, 1.2.3.0 in config/package-solution.json`.

**A new SPFx project gets a warning.** The SPFx generator writes `0.0.1` in `package.json` and `1.0.0.0` in `config/package-solution.json`. With the default options, exactly this pair gives a warning and the build passes. Any other difference fails the build. To make them equal, run `npm version 1.0.0 --no-git-tag-version`, which also updates `package-lock.json`.

The check runs in `heft build`, `heft test`, `heft start` and `heft package-solution`, for development and production. `npx heft check-version` runs only the check. While `heft start` runs, it checks again when one of the two files changes.

## Options

Options go in `options`, next to `pluginPackage`.

| Option | Type | Default | What it does |
| --- | --- | --- | --- |
| `fix` | `boolean` | `false` | Whether to change a version that differs, in place of failing the build |
| `source` | `"package.json"` or `"git-tag"` | `"package.json"` | Where the right version comes from |

An option with the wrong name or value fails the build.

| `source` | What is compared | What `fix` writes |
| --- | --- | --- |
| `"package.json"` | `solution.version` with `package.json` | `config/package-solution.json` |
| `"git-tag"` | Both files with the tag | `package.json` and `config/package-solution.json` |

### When versions are the same

`package.json` has three numbers, and `solution.version` has four.

| `package.json` | `solution.version` | Result |
| --- | --- | --- |
| `1.2.3` | `1.2.3.0` | Same |
| `1.2.3` | `1.2.3.7` | Same. The fourth number is yours to use |
| `1.2.3-beta.1`, `1.2.3+5` | `1.2.3.0` | Same. SPFx does not accept such a suffix in `solution.version` |
| `1.2.3` | `1.2.4.0` | Different |
| `1.2.3` | `1.2.3` | Different: `solution.version` must have four numbers |

- **The fourth number is not checked.** Use it to ship a package again without a new version in `package.json`, or to tell `1.2.3-beta.1` from `1.2.3`, which both give `1.2.3.0`
- **The versions of features are not compared or changed.** Those in `solution.features` decide when SharePoint upgrades a feature, so they have a life of their own
- **With `git-tag`, a suffix such as `-beta.1` counts for `package.json`,** which can hold it. Build metadata, such as `+5`, does not

### What `fix` does

It changes only the text of the version. Comments, indentation, line endings and everything else stay as they are, and a file that is already right is not written. When the first three numbers of `solution.version` differ, the fourth becomes `0`.

It changes files of your project, so commit the result. It does not change `package-lock.json`: after a fix of `package.json`, run `npm install --package-lock-only`.

**`fix` follows the source, also when that gives a lower version.** The build passes with a warning that names both versions, because SharePoint does not upgrade a solution to a lower one. In a new project with `source` at its default, `1.0.0.0` becomes `0.0.1.0`. If the solution is already in an app catalog, set the version in `package.json` first.

A file is replaced in one step, so a build that is stopped does not leave half a file. The build needs write access to the file and its folder. A build that is stopped can leave a file such as `package-solution.json.1234-….tmp` next to the original. Delete it, and do not commit it.

### Which Git tag counts

- **The highest version among the tags in the history of the current commit.** It does not have to be on the commit itself. A tag on another branch does not count
- **`v1.2.3` and `1.2.3` both count,** with or without a suffix such as `-beta.1`. Other tags are ignored, such as `v1.2`, `v1.2.3.4` or `latest`
- **In a monorepo, tags with the name of the package win.** For a package `@contoso/my-app`, those are `my-app@1.2.3`, `my-app-v1.2.3`, `my-app/v1.2.3`, and the same with `@contoso/my-app`. When there is one, tags without a name are ignored. Tags with another name never count
- **No tag, no Git or no repo fails the build.** The plugin only reads from Git. It never creates a tag or a commit
- **A build server often has no tags,** because it clones only the last commit. Fetch the full history. In GitHub Actions, set `fetch-depth: 0` for `actions/checkout`
- **In a shallow clone, a higher tag can be missing.** The plugin then uses a lower one, and warns that the clone is shallow. Fetch the full history

With `git-tag` and without `fix`, a build fails between the commit that raises the version and its tag. Create the tag before you build. `fix` does not help here: it goes back to the version of the last tag.

## Examples

Raise the version in `package.json` only, and let the build write the other:

```json
"taskPlugin": {
  "pluginPackage": "@andrewconnell/heft-version-sync-plugin",
  "options": {
    "fix": true
  }
}
```

Take the version of a release from its Git tag:

```json
"taskPlugin": {
  "pluginPackage": "@andrewconnell/heft-version-sync-plugin",
  "options": {
    "fix": true,
    "source": "git-tag"
  }
}
```

## Troubleshooting

- **`The versions are those of a new SPFx project, and they differ: …`** A warning, and the build passes. See [Configure](#configure).
- **`"solution.version" in config/package-solution.json is "…", and the version in package.json is …`** Correct the one that is wrong. `fix` can do it when `package.json` has the right one.
- **`"version" in package.json is "…", and the version in the Git tag … is …`** The `source` is `git-tag`. Create the tag for the new version, or change the file. `fix` changes the file to the version of the tag.
- **`"fix" lowered "…" in …`** A warning, and the build passes. The version in the source is lower than the one that the file had. If you raised the version, restore the file, and then create the tag, or with the default `source` set the version in `package.json`.
- **`This clone is shallow, so a higher tag than … can be missing.`** A warning. Fetch the full history and the tags, such as with `fetch-depth: 0` for `actions/checkout`.
- **`The "source" option is "git-tag", and the version could not be read: …`** The message has the reason:
  - `no tag with a version …`: create a tag, or fetch the tags. See [Which Git tag counts](#which-git-tag-counts)
  - `this clone is shallow …`: fetch the full history and the tags
  - `Git is not installed …`: install it on the computer or in the container that builds
  - `Git failed: … not a git repository`: the build runs on a copy without the `.git` folder
  - `Git failed: … malformed object name HEAD`: the repo has no commits
  - `Git failed: … dubious ownership`: another user owns the files, as in some containers. Git's message has the command that allows it
- **`config/package-solution.json has no "version" in "solution".`** Add it. The plugin does not follow `extends` in this file, and `fix` does not add a version that is missing.
- **`"version" in package.json is "…", which is not a version such as 1.2.3.`** It needs three numbers, without a `v`.
- **`Nothing to check: there is no config/package-solution.json.`** The build passes. SPFx reads the solution only from that path.
- **`Could not read …`** The file is not valid JSON or not UTF-8 text, or the build has no access. Comments are allowed.
- **`Could not write …`** The file is read-only, or the build cannot create a file in its folder. Change that, or turn off `fix`. With `git-tag`, the message also says when `package.json` was already changed.
- **`heft package-solution` packs the old version.** The `package-solution` phase does not have `"phaseDependencies": ["check-version"]`.
- **`heft start` does not notice a new tag.** Start it again. Start it again too when you change `package.json` and the web parts must show the new version: SPFx reads that file once.

## FAQ

### Why are the versions in package.json and package-solution.json different in an SPFx project?

A SharePoint Framework (SPFx) project has its version in two files, and nothing in SPFx compares them. Web parts usually take theirs from `package.json`, and the app catalog shows the one in `config/package-solution.json`. The SPFx generator writes `0.0.1` in the first and `1.0.0.0` in the second, so a new project starts with two versions.

`@andrewconnell/heft-version-sync-plugin` is a Heft plugin that stops the build when the two differ. With the default options, the pair of a new project gives only a warning.

### Does the version sync plugin change package.json or package-solution.json?

Not by default. `@andrewconnell/heft-version-sync-plugin` only compares the two versions, and fails the build when they differ.

With the `fix` option set to `true`, the plugin writes the version in place of failing the build. It changes only the text of the version, and it does not change `package-lock.json`. The plugin never creates a Git tag or a commit.

### How does a three-number version in package.json match the four-number version of an SPFx solution?

`@andrewconnell/heft-version-sync-plugin` treats the versions as the same when the first three numbers are equal, so `1.2.3` in `package.json` matches `1.2.3.0` and `1.2.3.7` in `solution.version`. The fourth number is not checked. The versions in `solution.features` are not compared or changed.

### Can an SPFx build take its version from a Git tag?

Yes. With the `source` option set to `"git-tag"`, `@andrewconnell/heft-version-sync-plugin` compares `package.json` and `config/package-solution.json` with the highest version among the tags in the history of the current commit. With `fix` also set, the plugin writes that version to both files.

Every place that builds the project then needs Git and the tags. A build server often clones only the last commit, so fetch the full history, such as with `fetch-depth: 0` for `actions/checkout` in GitHub Actions.

### Does the version check run for heft package-solution and production builds?

Yes. With the configuration in this README, the check of `@andrewconnell/heft-version-sync-plugin` runs in `heft build`, `heft test`, `heft start` and `heft package-solution`, for development and production. `heft package-solution` does not run the `build` phase, so the `package-solution` phase needs its own `"check-version"` entry in `phaseDependencies`.

While `heft start` runs, the plugin checks again when one of the two files changes.

## Supported versions

- SPFx 1.22 to 1.24
- Node.js 22.22.2 or later, and 24.15.0 or later. SPFx 1.22 supports Node.js 22 only
