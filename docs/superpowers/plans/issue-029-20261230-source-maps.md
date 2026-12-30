# Source maps plugin (#29)

## Proven first, in real SPFx 1.24.2 and 1.22.2 projects

- SPFx has its own switch for production maps: `properties.buildSourceMaps` on the accessor of `spfx-webpack-configuration-plugin`. It sets `hidden-source-map`, lets the minifier keep maps, and reads the maps of the compiled TypeScript. Positions in the minified bundle lead to the right lines of the `.ts` and `.tsx` files
- SPFx never packs `**/*.map`, so the maps go in after SPFx packs. A map needs the file in `ClientSideAssets/`, a `clientsideasset` relationship in `_rels/ClientSideAssets.xml.rels`, and a `Default` for `map` in `[Content_Types].xml`

## Design

One plugin, used as a task in two phases, because `heft package-solution` is a command of its own:

1. In `build`, it turns on the maps in production builds. `sourceMappingUrl` is a base URL. Without it, the bundles have no comment
1. In `package-solution`, after SPFx's task, `includeInPackage` adds the maps from `dist` to the package. A bundle in the package without a comment gets one, with the file name of the map next to it
1. An option in the phase where it does nothing fails the build

## Steps

1. Scaffold, then the package editor (`addMaps.ts`) and the comment (`comment.ts`), tests first
1. The plugin, tested with Microsoft's webpack task
1. Test project: a script looks up real positions, and checks the parts of the package
1. README, RUNBOOK, ADR
