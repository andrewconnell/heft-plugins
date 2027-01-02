# @andrewconnell/heft-eslint-plugin

Lints a SharePoint Framework project with its own ESLint and config, in place of the SPFx lint task.

[Documentation](https://heftplugins.andrewconnell.com/plugins/eslint/) · [Runbook for AI agents](https://heftplugins.andrewconnell.com/plugins/eslint/llms.txt) · [All plugins](https://heftplugins.andrewconnell.com/)

The lint task of SharePoint Framework (SPFx) runs in every build, cannot be limited to one kind of build, and does nothing in `heft start`. This plugin takes its place. You choose the builds that lint and what fails them, and it also lints in watch mode. It uses the ESLint version and the config that the project already has, so the build and your editor report the same problems. It works without any options and collects no data.

## Install

The project must build with Heft, as new projects do from SPFx 1.22 on. A project that builds with gulp cannot use this plugin.

```bash
npm install --save-dev @andrewconnell/heft-eslint-plugin
```

The plugin does not bring ESLint. A new SPFx project has it.

## Configure

Replace the plugin of the `lint` task in `config/heft.json`. A new SPFx project does not have this file, so create it:

```json
{
  "$schema": "https://developer.microsoft.com/json-schemas/heft/v0/heft.schema.json",
  "extends": "@microsoft/spfx-web-build-rig/profiles/default/config/heft.json",
  "phasesByName": {
    "build": {
      "tasksByName": {
        "lint": {
          "$taskPlugin.inheritanceType": "replace",
          "taskPlugin": {
            "pluginPackage": "@andrewconnell/heft-eslint-plugin"
          }
        }
      }
    }
  }
}
```

If the file exists, add only the `lint` task to `phasesByName.build.tasksByName`. Keep the name `lint`, and the line with `$taskPlugin.inheritanceType`: together they turn off the SPFx lint task. Every other task of the build stays as it is.

Then run `npx heft build --clean`. The output has a line such as `[build:lint] ESLint 9.37.0: checked 4 files with eslint.config.js`, and no longer has `Using ESLint version`.

## Options

Options go in `options`, next to `pluginPackage`.

| Option | Type | Default | What it does |
| --- | --- | --- | --- |
| `runIn` | `"all"`, `"development"`, `"production"` or `"none"` | `"all"` | The builds that lint. A production build is one with `--production`. **Nothing lints the other builds**, because the SPFx lint task is off too. They say so in one line. In a production build it is a warning, which Heft repeats at the end and which does not fail the build |
| `failOn` | `"error"`, `"warning"` or `"never"` | `"error"` | What fails the build. `"warning"` fails on errors and warnings. `"never"` reports what ESLint finds as warnings. A missing ESLint, and a config that ESLint cannot use, always fail the build |

An option with the wrong name or value fails the build.

### Which config and files

The plugin looks for the config in the project folder only. ESLint then reads it as it does from the command line.

| The project has | As in a new project of | What is linted |
| --- | --- | --- |
| `eslint.config.js`, or the same with `.mjs` or `.cjs`. With ESLint 9 or 10, also `.ts`, `.mts` or `.cts` | SPFx 1.24 | Every file in `src` that the config is for, as with `npx eslint src` |
| `.eslintrc.js`, or another `.eslintrc` file, or `eslintConfig` in `package.json` | SPFx 1.22 | The `.ts` and `.tsx` files in `src` |

A config in TypeScript needs the `jiti` package in the project. ESLint 8 cannot read one, so with ESLint 8 the plugin does not look for it.

ESLint 8 uses `eslint.config.js` when the project has both. To choose, set the environment variable `ESLINT_USE_FLAT_CONFIG`, which ESLint reads too. To leave files out, use `ignores` in `eslint.config.js`, or `ignorePatterns` in `.eslintrc.js`.

### What each build does

- **`heft build` and `heft test`:** every run lints every file, also without `--clean`. No result is kept between runs
- **`heft start` and `heft build-watch`:** it lints at the start, and again when a file that ESLint checks, the ESLint config, `tsconfig.json` or `package.json` changes. In between, it repeats the problems that are still there. When you save a file while it lints, it stops and starts again, so the rest of the build does not wait for it
- **While TypeScript reports an error,** `lint` does not run, because it comes after `typescript`. In watch mode, a change to the ESLint config then counts only after the type error is fixed
- **Rules that use types,** such as `no-floating-promises`: a change in one file can cause a problem in another. So each time, the plugin lints every file and reads all types again. A change to types outside `src`, such as an updated package, does not start a new lint by itself

### What the SPFx lint task did that this plugin does not

- `heft build --fix`. Run `npx eslint src --fix` instead
- The file `release/analysis-logs/lint.sarif`
- With `eslint.config.js`, linting files outside `src`

ESLint reads the TypeScript files itself, where the SPFx task shares them with the compiler. In a new project, that makes a build one or two seconds slower.

## Examples

Lint only production builds, and let the editor do it during development. In `config/heft.json`:

```json
"lint": {
  "$taskPlugin.inheritanceType": "replace",
  "taskPlugin": {
    "pluginPackage": "@andrewconnell/heft-eslint-plugin",
    "options": {
      "runIn": "production"
    }
  }
}
```

Fail on warnings too. Most rules in SPFx's own config are warnings:

```json
"options": {
  "failOn": "warning"
}
```

Change a rule for the project, in the `eslint.config.js` of SPFx 1.24. Add this to the end of the list:

```js
{
  files: ['**/*.ts', '**/*.tsx'],
  rules: {
    eqeqeq: 'error'
  }
}
```

## Troubleshooting

- **`must NOT have additional properties: sarifLogPath`** The line `"$taskPlugin.inheritanceType": "replace"` is missing, so the options of the SPFx lint task are still there. It goes next to `taskPlugin`, not in it.
- **The output has `Using ESLint version …`** The SPFx lint task still runs. The task with this plugin must have the name `lint`.
- **`This task is named "…"`** Under a name other than `lint`, the plugin does not replace the SPFx lint task. Both can then run, and every problem shows twice. Name the task `lint`.
- **`Nothing lints this … build`** The `runIn` option leaves out this kind of build. The build passes.
- **`The project's ESLint cannot be loaded.`** Install the project's packages. If `package.json` does not list `eslint`, add the version that your SPFx version uses.
- **`The project has no ESLint config.`** Create the file that the message names. A new SPFx project has one that you can copy. A config in a folder above the project does not count.
- **`ESLint … needs eslint.config.js …, and the project has only .eslintrc.js`** The config is for ESLint 8, and the project has a later version. Convert the config with ESLint's migration guide, or go back to ESLint 8.
- **`ESLint … could not run with …`** The config, a package that it uses, or a rule failed. The rest of the message is the reason, such as a package that is not installed.
- **`this version does not read that file`** The project has an `eslint.config.js`. Update ESLint to 8.57 or later.
- **`… reaching memory limit`** ESLint needs more memory. Set the environment variable `NODE_OPTIONS=--max-old-space-size=8192`, with a number of MB that the computer can spare.
- **`The project has ESLint …, and this plugin needs ESLint 8 or later`** Install the version that your SPFx version uses.
- **`checked 0 files`** There is nothing in `src` that the config is for, or it ignores everything.
- **`heft build: error: Unrecognized arguments: --fix.`** That option belongs to the SPFx lint task. Run `npx eslint src --fix`.
- **`heft start` does not notice a change** to a file that your config loads, such as shared rules. Start it again.

## FAQ

### Does the ESLint plugin replace the lint task of SPFx?

Yes. `@andrewconnell/heft-eslint-plugin` takes the place of the lint task of SharePoint Framework (SPFx). In `config/heft.json`, the task name `lint` and the line with `$taskPlugin.inheritanceType` together turn off the SPFx lint task, and every other task of the build stays as it is.

### Which version of ESLint does the ESLint plugin use?

`@andrewconnell/heft-eslint-plugin` uses the ESLint version and the config that the project already has, so the build and your editor report the same problems. The plugin does not bring ESLint.

It supports ESLint 8 with either kind of config, and ESLint 9 and 10 with `eslint.config.js`.

### Does the ESLint plugin lint in heft start?

Yes. In `heft start` and `heft build-watch`, `@andrewconnell/heft-eslint-plugin` lints at the start, and again when a file that ESLint checks, the ESLint config, `tsconfig.json` or `package.json` changes. The lint task of SPFx does nothing in `heft start`.

### Can I lint only production builds of an SPFx project?

Yes. Set the `runIn` option of `@andrewconnell/heft-eslint-plugin` to `"production"`, and only a build with `--production` lints. Nothing lints the other builds, because the SPFx lint task is off too, and they say so in one line.

### Do lint warnings fail the build with the ESLint plugin?

Not by default. The `failOn` option of `@andrewconnell/heft-eslint-plugin` is `"error"` unless you set it, and `"warning"` fails the build on errors and warnings. With `"never"`, the plugin reports what ESLint finds as warnings.

A missing ESLint, and a config that ESLint cannot use, always fail the build.

## Supported versions

- SPFx 1.22 to 1.24
- ESLint 8 with either kind of config, and ESLint 9 and 10 with `eslint.config.js`. With ESLint 8, `eslint.config.js` needs 8.57 or later
- Node.js 22.22.2 or later, and 24.15.0 or later. SPFx 1.22 supports Node.js 22 only
