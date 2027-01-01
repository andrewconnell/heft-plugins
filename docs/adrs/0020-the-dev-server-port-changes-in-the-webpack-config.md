---
number: "0020"
title: The dev server port changes in the webpack config, and a port in use ends Heft
status: Accepted
approval_date: 2027-01-01
---

# The dev server port changes in the webpack config, and a port in use ends Heft

## Context

The dev server plugin (#27) sets the port of `heft start`. This was read from SPFx's code and tried in real projects of SPFx 1.22.2 and 1.24.2.

- SPFx reads `port` from `config/serve.json` in two places: when it creates the webpack config, and in its task `configure-webpack-serve`. Neither has a hook before or after the read
- It then puts the port in six places: `devServer.port`, `devServer.client.webSocketURL`, `devServer.open`, the query string that `ServeInfoPlugin` prints, the address of the project in `ManifestPlugin`, and the address of every component in the cumulative manifest
- The last one is always `https://localhost:4321`, also when `config/serve.json` has another port. It is the first address that a page tries
- When another program has the port on the same address, webpack-dev-server throws an error that nothing catches, and the process ends. When the program is on the other address of `localhost`, or on macOS on all addresses, the dev server starts and nobody notices
- An error that a plugin throws from a webpack hook does not end `heft start`. Heft reports it and waits for a change to a file

### Options considered

**Option 1: change the objects in the webpack config (chosen)**

- Pros: changes no file of the project. Also corrects the address that SPFx leaves at 4321
- Cons: two of the places are private fields of SPFx's webpack plugins

**Option 2: write the port to `config/serve.json`**

- Pros: only a public setting
- Cons: a plugin that edits a file under version control. Leaves the address at 4321

**Option 3: change only `devServer`**

- Pros: only public fields
- Cons: the page looks for the manifests and the code at the old port, so debugging does not work

## Decision

Option 1.

- Change the config in `onConfigure` at stage 1, which is after SPFx and before the project's own files. See ADR [0008](0008-webpack-plugins-use-the-heft-accessor-hooks.md)
- Calculate the new value of every place before the first change. When one is not there, or does not get the new port, change nothing and fail, and name `config/serve.json` as the other way
- Give components an `https` address, because SPFx's dev server uses `https` unless the project changes it
- Check the port in `onAfterConfigure`, when it is final. Try to connect and to listen, on both addresses of `localhost`
- **When this plugin fails, it writes the message and ends the process with exit code 1.** The options are read once, so waiting for a change to a file helps nobody, and a script or an agent would wait forever. This is an exception to ADR 0008, for a plugin that works only in `heft start`

## Consequences

**Positive**

- One option changes the port everywhere, and a change in SPFx that the plugin can see is never half applied

**Trade-offs**

- A new version of SPFx can move the private fields. The plugin then fails with a message, and its test project fails
- One such change cannot be seen when the plugin runs: a new name for `baseUrl` in `cumulativeManifestProcessor._options`. SPFx does not set that field, so it looks the same as today. The components would then get port 4321 again. Only the test project catches it, because it loads each script from its first address
- Hooks of other plugins for the end of Heft do not run after such a failure, such as the record of the build metrics plugin. The same is true when webpack-dev-server ends the process
- Another program can take the port between the check and the start of the dev server. The error of webpack-dev-server then ends the process, as without the plugin

**Follow-up**

- When a new SPFx version comes out, run the test project. Look at whether SPFx has corrected the address at 4321

## References

- Issue: #27
- ADR: [0008](0008-webpack-plugins-use-the-heft-accessor-hooks.md)
