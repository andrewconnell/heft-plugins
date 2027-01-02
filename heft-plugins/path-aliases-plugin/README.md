# @andrewconnell/heft-path-aliases-plugin

Makes the path aliases of tsconfig.json work in the bundle of a SharePoint Framework project.

[Documentation](https://heftplugins.andrewconnell.com/plugins/path-aliases/) · [Runbook for AI agents](https://heftplugins.andrewconnell.com/plugins/path-aliases/llms.txt) · [All plugins](https://heftplugins.andrewconnell.com/)

With `paths` in `tsconfig.json`, code can import `@Store/Store` in place of `../../../store/Store`. TypeScript and your editor accept that, but TypeScript writes the import to its output as it is. In a SharePoint Framework (SPFx) project that builds with Heft, webpack then stops with `Module not found: Error: Can't resolve '@Store/Store'`, and Jest with `Cannot find module`. This plugin reads `paths` and gives the same aliases to webpack, so that you write each one only once. With one more line in your Jest config, tests get them too. It collects no data.

## Install

The project must build with Heft, as new projects do from SPFx 1.22 on. A project that builds with gulp cannot use this plugin.

```bash
npm install --save-dev @andrewconnell/heft-path-aliases-plugin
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
        "path-aliases": {
          "taskPlugin": {
            "pluginPackage": "@andrewconnell/heft-path-aliases-plugin"
          }
        }
      }
    }
  }
}
```

If the file exists, add only the `path-aliases` task to `phasesByName.build.tasksByName`.

If `tsconfig.json` has no aliases yet, add `paths` to its `compilerOptions`, and keep `extends` and everything else. The paths point to the source in `src`:

```json
"compilerOptions": {
  "paths": {
    "@Store/*": ["./src/store/*"],
    "@Components/*": ["./src/components/*", "./temp/sass-ts/components/*"]
  }
}
```

The second path of `@Components/*` is for [styles](#styles-and-images).

Then run `npx heft build --clean`. The output has the line `[build:path-aliases] Found 2 aliases in tsconfig.json: @Store/*, @Components/*`.

**If the project has tests, also [set up Jest](#jest).** `npm run build` runs the tests, and a test that reaches an import with an alias fails without it.

### Jest

Jest does not use webpack. Add `resolver` to `config/jest.config.json`. A new SPFx project does not have this file, so create it:

```json
{
  "extends": "@microsoft/spfx-web-build-rig/profiles/default/config/jest.config.json",
  "resolver": "@andrewconnell/heft-path-aliases-plugin/jest-resolver"
}
```

If the file exists, add only `resolver`. The task in `config/heft.json` is needed too: it writes the aliases to `temp/heft-path-aliases-plugin.json`, where the resolver reads them.

It works with [`@andrewconnell/jest-config-spfx`](https://heftplugins.andrewconnell.com/plugins/jest-config-spfx/), which has a resolver of its own for localized strings. Keep `extends` on that package and add the line. When the package is installed, this resolver hands over to the other one.

An alias to a `.mts` file works in the bundle and not in Jest, because TypeScript always writes such a file as an ES module.

Jest has room for one resolver. If your config already has another one, keep that, and repeat the aliases in `moduleNameMapper`. Jest runs the files in `lib-commonjs`:

```json
"moduleNameMapper": {
  "^@Store/(.*)$": "<rootDir>/lib-commonjs/store/$1"
}
```

## Options

Options go in `options`, next to `pluginPackage`.

| Option | Type | Default | What it does |
| --- | --- | --- | --- |
| `tsconfig` | `string` | `"tsconfig.json"` | The file with `paths`, relative to the project folder. What it extends is read too |

An option with the wrong name or type fails the build. SPFx always compiles with `tsconfig.json`, so with another file here, `tsconfig.json` must have the same aliases, for example because it extends that file.

### How an alias is found

The rules are those of TypeScript, and the plugin reads the file with the TypeScript of your project:

- **Where a path starts.** At `baseUrl` when it is set, and otherwise at the file that has `paths`, also when `tsconfig.json` extends that file.
- **`src` becomes `lib`.** Webpack bundles the JavaScript in `lib`, so an alias for `./src/store/*` finds `lib/store/*`. In Jest it is `lib-commonjs/store/*`. A path outside `src` stays as it is.
- **Which alias wins.** One without a `*`, and then the one with the longest text before the `*`.
- **Several paths.** The first one that has the file wins.
- **No path has the file.** The import goes on to `node_modules`. An alias that only has types, such as `"some-package": ["./src/types/some-package.d.ts"]`, therefore keeps working.
- **Installed packages** do not get the aliases for their own imports, also when they are linked from another folder, as with `npm link`. The same is true for every file outside the project: an alias can point to one, and the imports in that file do not get the aliases.

An alias fails the build when none of its paths exists. For a path with a `*`, the folder before the `*` must exist. If only some of the paths do not exist, the output names those, and the build passes.

- An alias whose only path is a folder in `src` that another task creates fails the first build, because the plugin can run before that task. Commit the folder, for example with a `.gitkeep` file.
- Write a path with the same upper and lower case as the folder. A difference can pass on macOS and Windows, and fail on a build server with Linux.

Without `paths`, the plugin logs one line and changes nothing.

### Your own webpack settings win

`config/webpack-patch.json` and `config/spfx-customize-webpack.js` run after this plugin. An alias that they set in `resolve.alias` wins over the same one in `tsconfig.json`. If you added aliases there because `paths` did not work, you can remove them.

### Styles and images

SPFx writes the types of styles and images to folders in `temp`, and TypeScript does not look there for an alias. Without a second path, an import such as `import styles from '@Components/Card.module.scss'` stops with `TS2307: Cannot find module`. Add the folder:

| Import | Second path, without `baseUrl` |
| --- | --- |
| `.scss`, `.sass` and `.css` files | `./temp/sass-ts/components/*` |
| Images and other assets, with `import`, from SPFx 1.24 on | `./temp/static-asset-ts/images/*` |

With `"baseUrl": "./src"`, the paths start with `../temp/`. In SPFx 1.22 there is no `static-asset-ts`. Use `require('@Images/logo.png')`, or declare the type once in a file such as `src/images.d.ts`:

```ts
declare module '*.png' {
  const url: string;
  export default url;
}
```

### Development, production and watch mode

The plugin works the same way in every kind of build. In watch mode it reads `tsconfig.json` once, and so does TypeScript. **After you change `paths`, stop `heft start` or `heft build-watch` and start it again.** New files in the folder of an alias are found without a restart.

### What it does not do

- **Aliases in Sass.** `@use '@Styles/colors'` in a `.scss` file is read by Sass, before webpack. Use a relative path.
- **`baseUrl` on its own.** With `"baseUrl": "./src"` and no alias, TypeScript also accepts `store/Store`. Add the alias `"*": ["./*"]` to make that work.
- **Aliases in the output.** The files in `lib`, and the `.d.ts` files next to them, keep the aliases. If you publish `lib` as an npm package, the projects that use it cannot find them.

## Examples

The aliases of a project that sets `baseUrl`, as many projects that come from gulp do:

```json
{
  "extends": "./node_modules/@microsoft/spfx-web-build-rig/profiles/default/tsconfig-base.json",
  "compilerOptions": {
    "baseUrl": "./src",
    "paths": {
      "@Store/*": ["./store/*"],
      "@Models/*": ["./models/*"],
      "@Components/*": ["./components/*", "../temp/sass-ts/components/*"],
      "@settings": ["./settings.ts"]
    }
  }
}
```

One alias for everything in `src`:

```json
"paths": {
  "@/*": ["./src/*", "./temp/sass-ts/*", "./temp/static-asset-ts/*"]
}
```

SPFx 1.22 does not create `temp/static-asset-ts`. Leave that path out there.

## Troubleshooting

- **`An alias in "paths" of … points to a folder or file that does not exist: …`** Correct the path in `tsconfig.json`. The message says where it starts. If you do not need the alias, remove it.
- **`The bundle has no aliases, because the task "path-aliases" failed`** from `[build:webpack]`: the error of `[build:path-aliases]` says what to correct.
- **`needs lib/resolver.js of @andrewconnell/jest-config-spfx`** in a test run: the two packages do not fit together. Install the newest version of both. Jest hides errors of a resolver, so the message is a line of its own, and each test file fails with a misleading `Cannot find module '…'`, which can name any package.
- **`TS2307: Cannot find module '@…'` from TypeScript:** for a style or an image, see [Styles and images](#styles-and-images). Otherwise the file does not exist, or the alias is spelled in another way.
- **`Module not found: Error: Can't resolve '@…'` from webpack:** the output must have the `Found … aliases` line with that alias. If it does, the file is not in `lib`. TypeScript writes its own output and `.json` files there, and SPFx copies images. Add other file types to `staticAssetsToCopy` in `config/typescript.json`. If you just added the alias, start `heft start` again.
- **`Cannot find module '@…' from 'lib-commonjs/…'` in a test:** set up [Jest](#jest).
- **`temp/heft-path-aliases-plugin.json does not exist`** in a test run: Jest has the resolver, and the plugin did not run. Add the task to `config/heft.json`, and run `npx heft test`, which builds first. Here too, the message is a line of its own next to a misleading `Cannot find module '…'`.
- **`The $['resolver'] option was not found`:** the package is not installed, or the name in `config/jest.config.json` is wrong. It ends with `/jest-resolver`.
- **`Skipped, because it does not exist: …`** The build passes. Another path of the same alias exists. Remove the path that does not, if you do not need it.
- **`Nothing to do: … has no "paths"`:** the build passes. Add `paths`, or set `tsconfig` to the file that has them.
- **`The "tsconfig" option … does not exist`:** the path starts at the project folder, not at `config`.
- **`The bundle has no aliases: this phase has no webpack task …`** The build passes. Move the task to the phase that runs webpack, which is `build` in SPFx projects.

## FAQ

### Why do tsconfig.json path aliases not work in a SharePoint Framework bundle?

TypeScript accepts an alias from `paths`, but writes the import to its output as it is. In an SPFx project that builds with Heft, webpack then stops with `Module not found: Error: Can't resolve`. `@andrewconnell/heft-path-aliases-plugin` reads `paths` in `tsconfig.json` and gives the same aliases to webpack, so that you write each one only once.

### Do the path aliases also work in Jest tests of an SPFx project?

Yes, with one more line. Jest does not use webpack, so add `"resolver": "@andrewconnell/heft-path-aliases-plugin/jest-resolver"` to `config/jest.config.json`. The task in `config/heft.json` is needed too, because it writes the aliases to the file that the resolver reads.

### Does the path aliases plugin replace the aliases in my own webpack settings?

No. `config/webpack-patch.json` and `config/spfx-customize-webpack.js` run after `@andrewconnell/heft-path-aliases-plugin`. An alias that they set in `resolve.alias` wins over the same one in `tsconfig.json`.

### Do I have to start heft start again after I change a path alias?

Yes. In watch mode, `@andrewconnell/heft-path-aliases-plugin` reads `tsconfig.json` once, and so does TypeScript. After you change `paths`, stop `heft start` or `heft build-watch` and start it again. New files in the folder of an alias are found without a restart.

### Do the path aliases work in Sass files?

No. `@andrewconnell/heft-path-aliases-plugin` gives the aliases to webpack, and Sass reads `@use '@Styles/colors'` in a `.scss` file before webpack. Use a relative path there.

## Supported versions

- SPFx 1.22 to 1.24
- Node.js 22.22.2 or later, and 24.15.0 or later. SPFx 1.22 supports Node.js 22 only
