---
number: "0011"
title: Source maps go into the package after SPFx packs it
status: Accepted
---

# Source maps go into the package after SPFx packs it

## Context

The source maps plugin (#29) creates source maps in production builds, and can add them to the `.sppkg` file. SPFx has no setting for either. #29 tried it on SPFx 1.22.2 and 1.24.2.

- SPFx's webpack config is created without maps in production. The accessor of its `spfx-webpack-configuration-plugin` has the property `buildSourceMaps`, which SPFx exports in its types but does not document. It sets `devtool` to `hidden-source-map`, lets the minifier keep the maps, and loads the maps of the compiled TypeScript
- SPFx packs every file in `release/assets` except `**/*.map`. The pattern is fixed in its code
- A `.sppkg` file is a zip file in the Open Packaging Conventions format. A file in it needs a relationship, and a content type for its extension
- `heft build` and `heft package-solution` are separate commands, and a task sees only its own options

### Options considered for the maps

**Option 1: SPFx's own switch (chosen)**

- Pros: one property. SPFx keeps its three settings in step
- Cons: not documented, so a new SPFx version can rename it. It also makes a `devtool` that the project sets take effect: without it, the minifier drops those maps

**Option 2: change `devtool`, the minifier and the loaders in `onConfigure`**

- Pros: the hook that ADR [0008](0008-webpack-plugins-use-the-heft-accessor-hooks.md) names
- Cons: copies code of SPFx, and reaches into the private options of its minifier

### Options considered for the package

**Option A: change the `.sppkg` file after SPFx's task (chosen)**

- Pros: the maps keep their names, and SPFx does all the rest
- Cons: depends on the names of two files in the package. Needs `taskDependencies` and a zip library

**Option B: give the maps another extension before SPFx packs them**

- Pros: SPFx adds the relationship and the content type itself
- Cons: the maps also land in `release/assets`, which `heft deploy-azure-storage` publishes. The public Microsoft 365 CDN serves `.map` by default, and not every other extension

**Option C: replace SPFx's `package-solution` task**

- Pros: full control
- Cons: every SPFx update can break it

## Decision

Options 1 and A.

- Set `properties.buildSourceMaps` when Heft gives access, which is before SPFx creates the config
- Fail a production build when webpack put a map in a bundle, such as with `inline-source-map` or `eval-source-map`, and write no bundles. The error is added before webpack writes, so the bundles with the map never reach `release`. Without `--clean`, bundles of an earlier build stay there and can still be packed, so the message says to build again with `--clean` first. The same applies to the map of a module that a loader writes into the code as an object, as `css-loader` does when webpack creates maps (#138). If that map is only of packages in `node_modules`, it is a warning. `source-map` passes, with a message that the maps are not deployed
- Add the maps in a task that depends on SPFx's `package-solution` task. Fail when SPFx did not write the package in this run: the time and size of the file are the same as when the plugin loaded
- Add for each map the file in `ClientSideAssets/`, a `clientsideasset` relationship, and the content type that SPFx uses for extensions that it does not know
- Use `jszip`, the library that SPFx writes the package with

## Consequences

**Positive**

- Positions in the final bundle lead to the right line of the TypeScript. The test project checks that on a real build
- Another plugin that adds files to a package can do it the same way

**Trade-offs**

- The feature needs two tasks in `heft.json`
- A project whose `devtool` had no effect in production can fail when it installs the plugin. The other choice, a warning, would let its source code be deployed
- The file in `sharepoint/solution/debug` does not have the maps

**Follow-up**

- Deploy a package with maps to a tenant before the first release. Only that shows that SharePoint accepts it and serves the maps
- When a new SPFx version comes out, run the test project. It fails if the switch or the package changed

## References

- Issue: #29
- ADR: [0008](0008-webpack-plugins-use-the-heft-accessor-hooks.md)
