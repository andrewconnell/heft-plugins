---
number: "0025"
title: Source maps leave the output in the build phase, and uploads never replace one
status: Accepted
approval_date: 2027-01-01
---

# Source maps leave the output in the build phase, and uploads never replace one

## Context

The source map upload plugin (#30) keeps the maps of production builds in Azure Blob Storage and removes them from the output. The source-maps plugin (#29) creates them in `dist`.

- `heft build`, `heft package-solution` and `heft deploy-azure-storage` are separate commands. The last two publish what the first one left
- Maps have the source code. A map that is published, or lost, cannot be taken back
- Tried on SPFx 1.24.2: the hash in the name of a bundle changes when its source map changes, also when the code of the bundle stays the same. So releases do not fight for a name
- Azure tells the access level of a container to an account with the role Storage Blob Data Reader or higher. The list of its access policies needs Storage Blob Data Owner

### Options considered for the moment

**Option 1: a task in the `build` phase that waits for webpack (chosen)**

- Pros: no later command can publish a map. Webpack's own list says which maps belong to this build
- Cons: a build on a developer's computer uploads too. The person must add `taskDependencies`, which the plugin checks

**Option 2: a command of its own, after the build**

- Pros: only the builds that are released upload
- Cons: whoever forgets it deploys with the maps in `dist`, and nothing tells them

### Options considered for a name that exists

**Option A: never replace, and compare (chosen)**

- Pros: maps of older releases stay. Building the same code twice works
- Cons: a project without a hash in its names must put the version in `pathPrefix`

**Option B: replace**

- Pros: never fails
- Cons: silently loses the map of an older release

**Option C: a folder for each build, made by the plugin**

- Pros: no names clash
- Cons: Application Insights looks for a map by the address of its bundle, and would not find it

## Decision

Options 1 and A.

- Delete the maps only when Azure confirmed all of them with HTTP 201, or has the same bytes already. Nothing in the container is deleted, also after a failure
- Fail before the sign-in when the output has maps of another build, when a bundle that webpack built points to a map next to it or has the map inside, as a comment or as an object with the source code (`css-loader` writes those), or when `includeInPackage` of the source-maps plugin is on
- Warn, and do not fail, for such an object that has only code from `node_modules`, for a map inside a file that webpack did not build, and for a comment in a string. The project often cannot change that code, or nobody can say whose map it is. The source-maps plugin (#29) also leaves such files alone
- Refuse a container that has a public access level, or an answer that is not from Azure Storage
- Sign in with Azure Identity, and send requests with `fetch`, as in ADR [0021](0021-plugins-that-load-from-azure-sign-in-with-azure-identity.md). A token goes only to the three addresses of Azure Blob Storage
- Watch mode uploads nothing, also with `--production`

## Consequences

**Positive**

- A failed upload can be repeated, and a build that passed has no `.map` file in `dist` or `release`, and no bundle that webpack built has a map in the forms that the README lists, except those that gave a warning

**Trade-offs**

- Everyone who runs a production build needs the role Storage Blob Data Contributor
- The container grows with each build. A lifecycle rule in Azure has to clean it up
- A map that gives a warning is still published
- A map in a form that the plugin does not know, such as a compressed one, is published without a word. A search for maps in any form is not possible
- The check of the access level does not see SAS tokens, a CDN with its own rights, or a later change
- A new Azure cloud needs a new version of the plugin
- The sign-in is a checked copy of the one in the Key Vault plugin. See ADR [0026](0026-plugins-share-code-as-checked-copies.md)

## References

- Issues: #30, #29, #33
- ADRs: [0011](0011-source-maps-go-into-the-package-after-spfx-packs-it.md), [0021](0021-plugins-that-load-from-azure-sign-in-with-azure-identity.md)
- [Source maps in Application Insights](https://learn.microsoft.com/azure/azure-monitor/app/source-map-support)
- [Put Blob](https://learn.microsoft.com/rest/api/storageservices/put-blob), [Get Container Properties](https://learn.microsoft.com/rest/api/storageservices/get-container-properties)
