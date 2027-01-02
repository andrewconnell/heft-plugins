# @andrewconnell/heft-define-plugin

Gives environment variables to the code of a SharePoint Framework project at build time.

[Documentation](https://heftplugins.andrewconnell.com/plugins/define/) · [Runbook for AI agents](https://heftplugins.andrewconnell.com/plugins/define/llms.txt) · [All plugins](https://heftplugins.andrewconnell.com/)

Code in a SharePoint Framework (SPFx) project runs in the browser, where the environment variables of your build do not exist. This plugin puts the ones that you choose in the bundle, so that a test build and a production build can use different addresses without a change in the code. It uses the `DefinePlugin` of the webpack that SPFx runs, and collects no data.

For what `DefinePlugin` does and when it helps in an SPFx project, read [Leveraging the Webpack Define Plugin in SPFx Projects](https://www.andrewconnell.com/articles/sharepoint-framework-leverage-webpack-define-plugin-spfx/). The article configures it in `gulpfile.js`. In a project that builds with Heft, use this plugin instead.

> [!CAUTION]
> Never use this for secrets. The values are plain text in the public bundle, and everyone who can open the page can read them. This includes passwords, API keys, client secrets, connection strings and tokens.

## Install

The project must build with Heft, as new projects do from SPFx 1.22 on. A project that builds with gulp cannot use this plugin.

```bash
npm install --save-dev @andrewconnell/heft-define-plugin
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
        "define": {
          "taskPlugin": {
            "pluginPackage": "@andrewconnell/heft-define-plugin"
          }
        }
      }
    }
  }
}
```

If the file exists, add only the `define` task to `phasesByName.build.tasksByName`.

The code now gets every environment variable whose name starts with `WEBPACK__`, under the same name. Tell TypeScript about each one in a file such as `src/variables.d.ts`, without `import` or `export` in it:

```ts
declare const WEBPACK__API_URL: string;
```

Then use it anywhere in the code:

```ts
const response = await fetch(`${WEBPACK__API_URL}/orders`);
```

Set the variable and build:

```bash
WEBPACK__API_URL=https://test.example.com npx heft build --clean
```

In PowerShell, run `$env:WEBPACK__API_URL = 'https://test.example.com'` first, and then the build.

The output has the line `[build:define] The code gets WEBPACK__API_URL`. The plugin's messages never have values. They have the names of variables in the environment and in the options. Names that only `envFile` has are counted and not shown, because after a typing mistake such a name can be a part of a value.

## Options

Options go in `options`, next to `pluginPackage`.

| Option | Type | Default | What it does |
| --- | --- | --- | --- |
| `prefix` | `string` | `"WEBPACK__"` | The code gets every environment variable whose name starts with this text, under the same name. It has only letters, digits, `_` and `$`, and does not start with a digit |
| `map` | `object` | none | More variables for the code, as `{ "name in the code": "name of the variable" }`. The name in the code can have dots, such as `process.env.API_URL` |
| `envFile` | `string` | none | A file with `NAME=value` lines, relative to the project folder. A variable that is set in the environment wins over the file |
| `required` | `string[]` | none | Names of variables that must be set and not empty, or the build fails. Each one starts with the prefix or is a variable in `map` |

An option with the wrong name or type fails the build.

Choose a `prefix` that only variables for this purpose have. With `A`, the code would also get `AWS_SECRET_ACCESS_KEY`.

### What the code gets

| The variable | In the code |
| --- | --- |
| Has a value | A string with exactly that text. `42` is `"42"` and `false` is `"false"`, which is truthy. Quotes, line breaks and code in the value stay text |
| Is empty | `""` |
| Is in `map`, and not set | `undefined`. The build passes, and the output names it. Declare it as `string \| undefined` |
| Has the prefix, and is not set | Nothing: the name does not exist, and the code fails in the browser with a `ReferenceError`. Put it in `required` |

- **The environment wins over `envFile`,** also when the variable in the environment is empty.
- **`map` wins over `prefix`** when both give the same name.
- **`required` has the names of variables,** not the names in the code. A name that the code would not get fails the build: one that has no prefix and is not in `map`, or whose name `map` gives to another variable.
- **A name can be set only once.** SPFx sets `DEBUG`, `DEPRECATED_UNIT_TEST` and `process.env.NODE_ENV`. The build fails if one of your names is one of these, or is set by a `DefinePlugin` or `EnvironmentPlugin` in `config/spfx-customize-webpack.js`. Other names in `process.env` are fine.
- **Some plugins hide what they set.** A webpack plugin that creates a `DefinePlugin` of its own when webpack starts it, as dotenv plugins do, is not noticed. When both set a name, webpack only warns with `Conflicting values for …`, and the code can get the value of the other plugin, although the output says that it gets the name from this one. Do not set the same names in both.

Webpack replaces the names when it creates the bundle. `window.WEBPACK__API_URL` and `const { API_URL } = process.env` do not work, and neither do unit tests in Jest, which do not use webpack: set the names on `globalThis` there.

### The env file

```bash
# A comment
WEBPACK__API_URL=https://dev.example.com
WEBPACK__TITLE="Orders #1"
```

- Put a value with a `#` in quotes. Without them, the value ends there
- In double quotes, `\n` is a line break. In single quotes it is not
- A `\"` does not work: it ends the value there, without a message. Put a value that has double quotes in single quotes or backticks: `WEBPACK__TITLE='Say "hello"'`
- `${OTHER}` is not replaced
- A line that is not `NAME=value` is ignored. The output counts such lines only when they start with the prefix and have a `=` in them. Use `required` to notice a mistake
- The file must exist and be UTF-8. It can be empty

The plugin reads the file for the code only. Other tasks do not get its variables.

### Development, production and watch mode

The plugin works the same way in every kind of build. It reads the variables and the file once, when webpack gets its config. **After you change the file or a variable, stop `heft start` or `heft build-watch` and start it again.** A new build always reads them again.

## Examples

Fail the build when the address of an API is not set, and use a file on your own computer. In `config/heft.json`:

```json
"taskPlugin": {
  "pluginPackage": "@andrewconnell/heft-define-plugin",
  "options": {
    "envFile": "config/define.env",
    "required": ["WEBPACK__API_URL"]
  }
}
```

Commit `config/define.env` with the values for development. A build server sets `WEBPACK__API_URL` in its environment, which wins.

Give the code variables that your build server already has, under names of your own:

```json
"options": {
  "map": {
    "BUILD_NUMBER": "GITHUB_RUN_NUMBER",
    "process.env.COMMIT": "GITHUB_SHA"
  }
}
```

These are not set on your own computer, so the code gets `undefined` there:

```ts
declare const BUILD_NUMBER: string | undefined;

const label = BUILD_NUMBER ?? 'local';
```

## Troubleshooting

An error of this plugin fails the `webpack` task, so it starts with `[build:webpack]`.

- **`The "required" option … not set, or are empty: …`** Set the variables that it names. If one is in `envFile`, check that the environment does not have an empty variable with that name, which wins over the file.
- **`The "required" option … names that the code would not get: …`** Use the name of the variable and not the name in the code, and add it to `map` if it does not start with the prefix. If `map` gives that name to another variable, require the other one, or use another name in `map`.
- **`The "map" option … names that code cannot use: …`** The name in the code comes first, and the variable second.
- **`The "envFile" option … does not exist`, `cannot be read` or `is not UTF-8 text`:** Correct the path, or save the file as UTF-8. On a build server that needs no file, create an empty one. In Windows PowerShell 5, `>` writes UTF-16: use `Set-Content -Encoding utf8`.
- **`heft-define-plugin and another webpack plugin both set …`** Use another name in `map` or another `prefix`, or remove the name from `config/spfx-customize-webpack.js`. If the message shows a count, compare the names in `envFile` with those in that file.
- **`Conflicting values for …` from webpack:** a plugin that this one cannot see sets the same name, such as a dotenv plugin. Remove the name from one of them.
- **`The code gets … names that only … has`:** the names that are in `envFile`, and not in the environment or the options. Add one to `required` to see its name.
- **`No values for the code: no variable starts with …`** The build passes, and the bundle did not change. Check the spelling, and that the variable reaches the build: in Bash or zsh, `export` it.
- **`Undefined in the code, because the variable in "map" is not set: …`** The build passes. Set the variable, or add it to `required` to make the build fail.
- **`Skipped, because code cannot use these names: …`** The variable has the prefix, and a character such as `-` in its name. Give it a name in `map`.
- **`Skipped … of … that … not NAME=value`:** the file has lines that start with the prefix, and have no `=` directly after a name that code can use, such as `WEBPACK__A: b=c` or `WEBPACK__A-B=c`. Correct them.
- **`Nothing to do: this phase has no webpack task …`** The build passes. Move the task to the phase that runs webpack, which is `build` in SPFx projects.
- **`ReferenceError: WEBPACK__… is not defined` in the browser:** the variable was not set in that build. Add it to `required`.
- **`Cannot find name 'WEBPACK__…'` from TypeScript:** declare it, as in [Configure](#configure).
- **A webpack error shows a value.** Webpack prints the text of an `import()` that it cannot find, and that text can come from a variable.

## FAQ

### Can I put an API key or another secret in the bundle with the define plugin?

No. `@andrewconnell/heft-define-plugin` puts the values in the bundle of a SharePoint Framework (SPFx) project as plain text, and everyone who can open the page can read them. Never use it for passwords, API keys, client secrets, connection strings or tokens.

### How do I use webpack's DefinePlugin in an SPFx project that builds with Heft?

Add `@andrewconnell/heft-define-plugin` to `config/heft.json`. The plugin uses the `DefinePlugin` of the webpack that SPFx runs, and the code gets every environment variable whose name starts with `WEBPACK__`, under the same name.

In a project that builds with gulp, `DefinePlugin` is configured in `gulpfile.js`, and such a project cannot use this plugin.

### Does the define plugin fail the build when an environment variable is not set?

Only when the variable is in the `required` option of `@andrewconnell/heft-define-plugin`. Then a variable that is not set, or is empty, fails the build.

Without `required`, the build passes. A variable in `map` that is not set is `undefined` in the code, and a name with the prefix that is not set does not exist, so the code fails in the browser with a `ReferenceError`.

### Do I have to start heft start again after I change an environment variable?

Yes. `@andrewconnell/heft-define-plugin` reads the variables and the `envFile` once, when webpack gets its config. After you change the file or a variable, stop `heft start` or `heft build-watch` and start it again.

### Do unit tests in Jest get the variables of the define plugin?

No. Webpack replaces the names when it creates the bundle, and unit tests in Jest do not use webpack. Set the names that `@andrewconnell/heft-define-plugin` gives to the code on `globalThis` in the tests.

## Supported versions

- SPFx 1.22 to 1.24
- Node.js 22.22.2 or later, and 24.15.0 or later. SPFx 1.22 supports Node.js 22 only
