# CLAUDE.md

Notes for work on `@andrewconnell/heft-source-map-upload-plugin`. The rules for every plugin are in [`PLUGIN.md`](../../.claude/rules/PLUGIN.md), and the options are in [`README.md`](README.md).

## Files

- `src/SourceMapUploadPlugin.ts`: the order of the steps, and the connection to Heft and webpack
- `src/options.ts`: checks the options, and has the list of clouds. A token goes to `accountUrl`
- `src/output.ts`: finds the maps of this build, checks what the bundles point to, and deletes the maps
- `src/comment.ts`: reads what a bundle says about its map, and finds a map in a comment or a string
- `src/mapObjects.ts`: finds maps that are objects in the code, and tells whether they are from a library. The source maps plugin has the same copy: see ADR [0026](../../docs/adrs/0026-plugins-share-code-as-checked-copies.md)
- `src/blobStorage.ts`: checks the container, uploads, and turns Azure's errors into messages
- `src/signIn.ts`, `src/azureRequest.ts`: know nothing about maps. `signIn.ts` and `noRealAzure.spec.util.ts` are copies that must stay the same in the plugins that `scripts/shared-code.mts` lists: see ADR [0026](../../docs/adrs/0026-plugins-share-code-as-checked-copies.md). After a change, run `node scripts/shared-code.mts source-map-upload-plugin`. `azureRequest.ts` and `fakeAzure.spec.util.ts` are this plugin's own versions, so look at them when the shared ones get a fix

## Decisions

- **Why the maps leave the output in the `build` phase, and why nothing in the container is replaced,** is in ADR [0025](../../docs/adrs/0025-source-maps-leave-the-output-in-the-build-phase.md)
- **Every check of the output comes before the sign-in, and the check of the container before the first upload.** A map is deleted only when all are confirmed. Keep this order
- **Nothing that came from outside is printed as it is.** Not the text of an answer, not an error of Azure Identity or `fetch`, and no `cause`, which `--debug` can print. An option that is wrong is not shown either
- **`AZURE_LOG_LEVEL` can print an access token.** It is the log of Azure Identity, which the plugin cannot filter. A case in the test project records it. When that case fails after an update of the library, look at what it logs now, and correct the README
- **There is no way to allow another address,** not by an option, a variable or a flag. Tests replace `fetch` in their own process instead
- **A map inside a bundle fails when it is a comment, in webpack's `eval`, or an object with the source code.** An object passes with a warning when its paths, or the module that webpack took it from, are in `node_modules`. A comment in a string is a warning too, because nobody can say whose it is.
- **The search is for a whole object of fixed values,** not for the name of a loader. Code that handles maps has variables in the object. The tests run the real `css-loader` and Sass, and bundle `source-map`, which must stay silent
- **Files that webpack did not build give a warning.** This is the same choice as in the source-maps plugin. Code that makes a map has no data after `data:`, and is ignored
- **`config/heft.json` is read with Heft's own rules for `extends`.** Without them, a file replaces the phases of the one that it extends, and `includeInPackage` is missed
- **The list of maps comes from webpack, and is compared with the folders.** A map that is only in a folder is from an older build, and can be of other code

## Tests

Azure Identity is the real one in every test, and `az` may be signed in on the computer that runs them. So no test may start it, or connect to anything but the local server:

- `noRealAzure.spec.util.ts` runs before each test file. It takes `PATH`, the home folder and the `AZURE_` variables away from the real process, and refuses every connection
- `fakeAzure.spec.util.ts` adds the fake `az` and a local server, and writes down every other connection that something tries
- `fake/azure.mts` does the same for the test project. When Heft ends, it also prints what is in the output

Never remove one of these because another one seems to be enough. The unit tests run Microsoft's own webpack task on real files.
