# Templates

The start of a new plugin. From the repo root:

```bash
node scripts/new-plugin.mts webpack-config-dump "Writes the final webpack config to a file."
npx -y @microsoft/rush@5.183.0 update
```

This creates `heft-plugins/webpack-config-dump-plugin` and `test-projects/webpack-config-dump-plugin`, and registers the package with Rush and release-please. The result builds, passes its tests and packs.

It is a working sample: it fails the build when a file holds a forbidden text. Replace that with the plugin's own behavior:

1. The options, in `src/schemas/` and in the interface
1. The code and its tests. `fakeHeft.spec.util.ts` runs a plugin on real files, in a normal build and in watch mode, and can give it access to another plugin such as webpack's
1. The pass and fail cases in the test project
1. `README.md` and `RUNBOOK.md`. A check fails while either still says TODO
1. `category` in `package.json`, which decides where the site lists the plugin. `CATEGORIES` in `scripts/plugin-rules.mts` has the choices. `presets-and-tools` is not one of them: it is for the packages in `packages/`
1. The setup command's list: run `node scripts/setup-catalog.mts` when the `config/heft.json` under "Configure" in `README.md` is final. A check fails while the list does not have it

A correction that every new plugin needs belongs here, in the same pull request.

There is no template for a package that is not a Heft plugin. Create it in `packages/<name>`, with its test project in `test-projects/<name>`, set `category` to `presets-and-tools` in its `package.json`, and add it to `rush.json`, `release-please-config.json` (component `<name>`) and `.release-please-manifest.json` (`0.0.0`). Its row in the root `README.md` goes under "Presets and tools". `node scripts/plugin-rules.mts` says what is missing.
