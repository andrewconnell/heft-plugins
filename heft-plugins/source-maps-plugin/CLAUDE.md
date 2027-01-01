# CLAUDE.md

Notes for work on `@andrewconnell/heft-source-maps-plugin`. The rules for every plugin are in [`PLUGIN.md`](../../.claude/rules/PLUGIN.md), and the options are in [`README.md`](README.md).

## Files

- `src/SourceMapsPlugin.ts`: decides by the phase what to do, and connects to SPFx's webpack config and to webpack
- `src/addMaps.ts`: adds the maps to a `.sppkg` file
- `src/comment.ts`: the `sourceMappingURL` comment, and the check of the `sourceMappingUrl` option
- `src/mapObjects.ts`: finds maps that are objects in the code, and tells whether they are from a library. The source map upload plugin has the same copy: see ADR [0026](../../docs/adrs/0026-plugins-share-code-as-checked-copies.md)
- `src/schemas/`: the options, which Heft checks before the plugin runs

## Decisions

- **Why SPFx creates the maps, and why the package is changed after SPFx packs it,** is in ADR [0011](../../docs/adrs/0011-source-maps-go-into-the-package-after-spfx-packs-it.md)
- **The phase decides what the task does.** A plugin cannot read the options of a task in another phase, so an option in the wrong phase is an error, and not ignored
- **The comment for a map in the package is added in the package.** Only there is it certain that the map is next to the bundle. The build cannot know
- **Maps of production builds never go to `release`.** `heft deploy-azure-storage` publishes `release/assets`, so SPFx's `releaseMapFiles` stays off. In development builds, SPFx copies them there itself
- **The message about the bundles is read from their final text.** The project's own webpack files run after this plugin, and can put a comment or the whole map in the bundles
- **A production build with a map in a bundle fails before webpack writes anything.** SPFx's switch makes the project's `devtool` take effect, so the plugin would otherwise publish the source code. An error after the bundles are written would leave them in `release`, where a later `heft package-solution` finds them
- **A map that a loader writes as an object counts too.** `css-loader` does that when webpack creates maps, which this plugin turns on. Such a map fails the build, unless all its paths are in `node_modules` or a module from there has the same map in its code. Then it is a warning. The search is for a whole object of fixed values, so code that handles maps does not count
- **Only what webpack built counts.** The text of a library can contain a map, and that must not fail the build. The plugin checks and changes only the files of webpack's chunks, also those of child compilers, and not files that the project copies
- **A comment is cut only when it is on the last line, on its own.** Everything else can be code. When in doubt, the new comment goes below the old one, and browsers use the last
- **Bundles are not `immutable`.** Webpack would keep a file of an earlier build with the same name, and the name does not depend on the comment
- **`sourceMappingUrl` refuses a user name, a password and a `?`,** and the message does not repeat the value. The address ends up in every bundle

## Tests

The tests run Microsoft's own webpack task, from `@rushstack/heft-webpack5-plugin`, on a `webpack.config.js` in a temporary folder. The switch of SPFx is a stand-in there. The test project proves the rest: `project/checks/check-maps.mts` runs as a Heft task, follows names in the real minified bundle to the TypeScript on disk, and checks the parts of the `.sppkg` file.
