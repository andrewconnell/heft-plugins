# App catalog deploy plugin

**Issue:** #32. The issue is the design. This plan holds only what it left open.

1. **Sign-in:** ask the CLI for Microsoft 365 for a token (`m365 util accesstoken get`). Microsoft's page on the app catalog API names that CLI, and it signs in on a computer and on a build server. No option, no secret in the project
1. **Task:** in SPFx's `package-solution` phase, after its `package-solution` task. The `--deploy` flag is a parameter of the plugin, so Heft adds it to `heft package-solution`
1. **Gates, before any network call:** `--deploy`, not in watch mode, `--production`, valid options, and a package that this run made
1. **Target:** `siteUrl` is always the site that has the catalog. Before the upload, ask SharePoint whether the catalog of that scope is there, and stop if not
1. **Calls:** `Add(overwrite=true)`, then `Deploy`, with waits for `Retry-After`. Errors hold a status, SharePoint's error code and a request id, never a body
1. **Tests:** a local HTTP server and a fake `m365`, with every connection that leaves the computer refused. The same in the SPFx test project through a file that Node.js loads first
1. README, RUNBOOK with an approval before each deploy, ADR 0013
