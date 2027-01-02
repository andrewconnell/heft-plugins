# CLAUDE.md

Notes for work on `@andrewconnell/spfx-rig`. The rules for every package are in [`PLUGIN.md`](../../.claude/rules/PLUGIN.md). This one is not a Heft plugin, so it has no `heft-plugin.json` and no options schema. It is a rig: see ADR [0029](../../docs/adrs/0029-the-rig-extends-microsofts-and-depends-on-released-plugins.md).

## Files

- `profiles/default/config/heft.json`: extends the file of Microsoft's rig, and adds the four plugins. No entry has `options`
- The other files in `profiles/default/config/`: each one only extends the file with the same name in Microsoft's rig. Heft looks in one rig only, so a config file that Microsoft's rig has and this folder does not is lost
- `src/profile.spec.ts`: the tests. The package has no other code, and `lib/` holds only the compiled tests, which npm does not get

## Decisions

- **The files are in `profiles/`, and not in `lib/`.** `@rushstack/rig-package` reads `profiles/<name>/` at the top of the package. Nothing is built, so a change is live without a build
- **The four plugins are dependencies.** Heft looks for a plugin from the folder of the `heft.json` that names it, which is in this package
- **Microsoft's rig and Heft are peer dependencies.** The project has them, and a second copy would be another build
- **The plugins come from npm, also in this repo.** `rush.json` lists them in `decoupledLocalDependencies`. Otherwise Rush does not install until the ranges are `workspace:` references, and `npm pack` would publish those as they are. A change to a plugin reaches the rig when it is released
- **The ranges accept patch releases only,** because `^0.1.0` means that before `1.0.0`. After a plugin releases a minor version, raise its range here in a `feat:` or `fix:` pull request, and the test project checks the rig with it
- **Nothing in the rig has options.** A plugin that gets a new default gets it here too. An option in the rig would be a second place where defaults are decided

## Tests

- The unit tests read the files, and run the real Heft in a folder with a stand-in for Microsoft's rig, which is not installed in this repo
- [`test-projects/spfx-rig`](../../test-projects/spfx-rig/) builds a new SPFx project with only `config/rig.json` changed, on both SPFx versions. It installs the packed rig, and npm gets the four plugins from the registry, as for a user

## After an SPFx update

1. List `node_modules/@microsoft/spfx-web-build-rig/profiles/default/config/` in the new base project. For a new file, add one here that extends it, and add its name to `MICROSOFT_FILES` in the tests.
1. Compare the names of the phases and tasks in Microsoft's `heft.json` with `check-version`, `stylelint` and `spfx-doctor`. A task of Microsoft with the same name would merge with ours.
