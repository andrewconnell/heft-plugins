# @andrewconnell/heft-env-validator-plugin

Checks the environment variables of a SharePoint Framework project before the build starts.

[Documentation](https://heftplugins.andrewconnell.com/plugins/env-validator/) · [Runbook for AI agents](https://heftplugins.andrewconnell.com/plugins/env-validator/llms.txt) · [All plugins](https://heftplugins.andrewconnell.com/)

A SharePoint Framework (SPFx) build that needs an environment variable often runs without it, and the solution then fails in SharePoint. This plugin compares the variables with a JSON schema in the project, and stops the build before anything is compiled when one is missing or wrong. Messages show the name of a variable and never its value. The plugin collects no data.

**It only checks.** It reads `.env` to check it, and does not put those variables in the environment of the build. Load them with the tool that you already use.

## Install

The project must build with Heft, as new projects do from SPFx 1.22 on. A project that builds with gulp cannot use this plugin.

```bash
npm install --save-dev @andrewconnell/heft-env-validator-plugin
```

## Configure

Add the `check-env` phase to `config/heft.json`, and let `build` depend on it. A new SPFx project does not have this file, so create it:

```json
{
  "$schema": "https://developer.microsoft.com/json-schemas/heft/v0/heft.schema.json",
  "extends": "@microsoft/spfx-web-build-rig/profiles/default/config/heft.json",
  "phasesByName": {
    "check-env": {
      "tasksByName": {
        "env-validator": {
          "taskPlugin": {
            "pluginPackage": "@andrewconnell/heft-env-validator-plugin"
          }
        }
      }
    },
    "build": {
      "phaseDependencies": ["check-env"]
    }
  }
}
```

If the file exists, add the `check-env` phase, and add `"check-env"` to `phaseDependencies` of the `build` phase. Keep everything else.

The check has a phase of its own because Heft runs the tasks of one phase side by side. In the `build` phase, others would start before the check is done.

Then create `env.schema.json` in the project folder, next to `package.json`:

```json
{
  "$schema": "http://json-schema.org/draft-07/schema#",
  "type": "object",
  "properties": {
    "API_URL": {
      "description": "Address of the API.",
      "type": "string",
      "format": "uri"
    },
    "API_TIMEOUT": {
      "description": "Seconds to wait for the API.",
      "type": "integer",
      "minimum": 1
    }
  },
  "required": ["API_URL"]
}
```

Then run `npx heft build --clean`. When `API_URL` is not set, the build stops with `[check-env:env-validator] Error: API_URL is missing. Set it in the environment or in .env`. When it is, the output has a line that starts with `[check-env:env-validator] Checked 2 variables with env.schema.json`.

The check runs in `heft build`, `heft test` and `heft start`, for development and production. `npx heft check-env` runs only the check. `heft package-solution` does not run it. While `heft start` runs, it checks again when the schema or `.env` changes.

## Options

Options go in `options`, next to `pluginPackage`.

| Option | Type | Default | What it does |
| --- | --- | --- | --- |
| `schemaFile` | `string` | `"env.schema.json"` | Path to the JSON schema that lists the variables, relative to the project folder. When the option is set, a file that does not exist fails the build |
| `envFile` | `string` | `".env"` | Path to a file with variables, relative to the project folder. The file does not have to exist |
| `writeExample` | `boolean` | `false` | Whether to write `.env.example`, with the name of each variable and no values |

An option with the wrong name or type fails the build.

### Where values come from

- **The environment wins.** A variable that is set in the environment is used, and the one in `envFile` is ignored. This is also so when the one in the environment is empty
- **An empty value counts as not set.** A required variable that is empty fails the build, and the value of an optional one is not checked
- **`envFile` can be missing,** which is normal on a build server. Then only the environment counts
- **`envFile` has the format that Node.js reads** with `--env-file`: `NAME=value`, with optional quotes and `#` comments. A line that has another form is ignored
- **A `default` in the schema is not used.** The plugin does not set variables

### What a schema can do

The plugin reads schemas of draft-07, which is also used without a `$schema`, and of 2020-12. They must be plain JSON, without comments.

A variable is always text. The plugin converts it to the `type` that the schema gives it in `properties`, directly or through a `$ref` in the same file:

| `type` | Text that fits |
| --- | --- |
| `string`, or none | Any text. Without a `type`, `"const": 5` never fits, because `5` is a number and the variable is text |
| `integer`, `number` | A number as in JSON, such as `8080`, `-1` or `1.5`. Not `007`, `0x1F`, `+5`, or a number with spaces around it. `integer` does not accept `1.5` |
| `boolean` | `true` or `false`, in lower case. Not `1` or `yes` |

- **Rules for one variable:** `enum`, `const`, `pattern`, `format`, `minLength`, `maxLength`, `minimum`, `maximum`, `exclusiveMinimum`, `exclusiveMaximum` and `multipleOf`. The formats are those of [`ajv-formats`](https://ajv.js.org/packages/ajv-formats.html), such as `uri`, `email`, `uuid` and `date`
- **Rules between variables:** `required`, `if` with `then` and `else`, `anyOf`, `oneOf`, `allOf`, `not`, and `dependencies` or `dependentRequired`. A `type` inside one of these checks the variable, and does not convert it. Give the variable its `type` in `properties` too
- **Rules for names that the schema does not list:** `patternProperties`, and `additionalProperties` inside `allOf` and the like. When a variable from `envFile` breaks such a rule, the message says `A variable whose name is not in the schema`. The plugin does not show the name, because Node.js takes everything before the first `=` of a line as the name, and in a broken line that can be a part of a secret. Several of them give one message. List a variable in `properties` to see its name. It must then meet both its own rules and those of the pattern
- **Ignored:** `additionalProperties` at the top of the schema. The environment always has variables that the schema does not list, such as `PATH`
- **Not possible:** `propertyNames`, `minProperties`, `maxProperties` and `unevaluatedProperties` at the top of the schema, a variable that is an `array` or an `object`, and a `$ref` to another file. These fail the build

A keyword or format that does not exist fails the build, so a typing error such as `requird` is found.

### What `writeExample` does

It writes `.env.example` in the project folder, from the schema only. Each variable gets its description, whether it is required, its type or allowed values, and an empty value. Commit the file.

If the file exists, everything in it stays. The plugin adds only the variables that the file does not list, at the end. A file that is not UTF-8 text fails the build, and is not changed. A variable in a comment, such as `#API_URL=`, counts as listed. It does not remove old variables, or update a description that changed. Delete the file to have it written again.

It is written in every kind of build, also when the check then fails.

## Examples

Require a variable only when another one has a certain value, in `env.schema.json`:

```json
{
  "$schema": "http://json-schema.org/draft-07/schema#",
  "type": "object",
  "properties": {
    "API_MODE": { "enum": ["mock", "live"] },
    "API_KEY": { "type": "string", "minLength": 20 }
  },
  "required": ["API_MODE"],
  "if": {
    "properties": { "API_MODE": { "const": "live" } },
    "required": ["API_MODE"]
  },
  "then": { "required": ["API_KEY"] }
}
```

Use other files, and keep `.env.example` up to date. In `config/heft.json`:

```json
"taskPlugin": {
  "pluginPackage": "@andrewconnell/heft-env-validator-plugin",
  "options": {
    "schemaFile": "config/env.schema.json",
    "envFile": ".env.local",
    "writeExample": true
  }
}
```

## Troubleshooting

- **`Nothing to check: there is no env.schema.json. …`** The build passes. Create the schema, or set `schemaFile`.
- **`… is missing. Set it in the environment or in .env`** The variable is required and not set.
- **`… is empty (set in …)`** The variable is required and has no value. If it is empty in the environment, a value in `.env` does not help: remove it from the environment, or give it a value there. On a build server, this is often a secret that does not exist or that the build may not read.
- **`… must be integer (set in …)`,** or another rule: the value does not fit the schema. The message says where the value comes from, and does not show it.
- **`A variable whose name is not in the schema must … (set in .env)`** A rule such as `patternProperties` found it. Look in `envFile` for a line without a `=` after the name, or a value that is on more than one line without quotes. Otherwise, check the variables that the rule is for.
- **`One of these must be fixed: …`** The schema has an `anyOf` or `oneOf`, and no choice in it fits.
- **`the variables do not meet "…"`** A rule between variables does not fit, such as a `oneOf` with more than one choice that does.
- **`… is not a schema that this plugin can use: …`** The message has the reason. `strict mode: missing type "string"` means that a rule such as `pattern` needs `"type": "string"` next to it.
- **`The "schemaFile" option is "…", and … does not exist.`** The path starts at the project folder, not at `config/`.
- **`Could not read …`, `Could not write .env.example …`** The build has no access, or a folder has that name.
- **`Could not write .env.example: it is not UTF-8 text.`** Save the file as UTF-8 in your editor, or delete it to have it written again.
- **`"writeExample" writes .env.example, which is also the "envFile" option.`** Read from another file, or turn off `writeExample`.
- **The check passes, and the variable is `undefined` in the build.** It is only in `.env`, and nothing loads that file. See the top of this page.
- **Other tasks start before the check is done.** The task is in the `build` phase, or `build` does not have `"phaseDependencies": ["check-env"]`.
- **An old `dist` is still there after the check failed.** The `build` phase did not start, so `--clean` did not delete it. Do not package the solution after a build that failed.
- **`heft start` does not notice a variable that changed in the environment.** Start it again.

## FAQ

### Does the env-validator plugin load the .env file into the build?

No. `@andrewconnell/heft-env-validator-plugin` only checks. It reads `.env` to check it, and does not put those variables in the environment of the build, so load them with the tool that you already use.

### When does the env-validator plugin check the environment variables?

`@andrewconnell/heft-env-validator-plugin` checks before anything is compiled, in `heft build`, `heft test` and `heft start`, for development and production. While `heft start` runs, it checks again when the schema or `.env` changes.

`npx heft check-env` runs only the check, and `heft package-solution` does not run it.

### Why does the env-validator plugin have a phase of its own in config/heft.json?

Heft runs the tasks of one phase side by side. In the `build` phase, other tasks would start before the check of `@andrewconnell/heft-env-validator-plugin` is done, so the check is in a `check-env` phase that `build` depends on.

### Does the env-validator plugin show the values of variables in the build output?

No. The messages of `@andrewconnell/heft-env-validator-plugin` show the name of a variable and never its value. For a variable from the env file whose name is not in the schema, the plugin does not show the name either, because in a broken line that can be a part of a secret.

### Which JSON Schema versions does the env-validator plugin read?

`@andrewconnell/heft-env-validator-plugin` reads schemas of draft-07, which is also used without a `$schema`, and of 2020-12. They must be plain JSON, without comments.

A variable is always text, so the plugin converts it to the `type` that the schema gives it in `properties`: `string`, `integer`, `number` or `boolean`.

## Supported versions

- SPFx 1.22 to 1.24
- Node.js 22.22.2 or later, and 24.15.0 or later. SPFx 1.22 supports Node.js 22 only
