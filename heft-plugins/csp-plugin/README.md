# @andrewconnell/heft-csp-plugin

Lists the script origins that a SharePoint Framework solution needs in the Content Security Policy.

[Documentation](https://heftplugins.andrewconnell.com/plugins/csp/) · [Runbook for AI agents](https://heftplugins.andrewconnell.com/plugins/csp/llms.txt) · [All plugins](https://heftplugins.andrewconnell.com/)

SharePoint Online has a Content Security Policy (CSP), and modern pages do not load a script from an origin that the tenant does not trust. This plugin lists the origins that the bundles of a SharePoint Framework (SPFx) solution load scripts from, and says which ones a person must still add. It works without any options, contacts none of the origins and collects no data. Microsoft explains the policy in [Support for Content Security Policy in SharePoint Online](https://learn.microsoft.com/sharepoint/dev/spfx/content-securty-policy-trusted-script-sources).

**The list is not complete, and an empty list is no proof that the solution loads no scripts.** The plugin reads the result of the build. It cannot see an address that is put together at run time, and can miss one that goes through a function, an object or a package's own loader. See [What it cannot find](#what-it-cannot-find).

## Install

The project must build with Heft, as new projects do from SPFx 1.22 on. A project that builds with gulp cannot use this plugin.

```bash
npm install --save-dev @andrewconnell/heft-csp-plugin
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
        "csp": {
          "taskPlugin": {
            "pluginPackage": "@andrewconnell/heft-csp-plugin"
          }
        }
      }
    }
  }
}
```

If the file exists, add only the `csp` task to `phasesByName.build.tasksByName`.

Then run `npx heft build --clean`. The output has the list:

```text
[build:csp] Found 2 script origins in the bundles. Addresses that are put together at run time, or passed through a function, an object or a package's own loader, can be missing.
[build:csp]   https://cdn.jsdelivr.net
[build:csp]     SharePoint adds it when the solution is installed: "jquery" in "externals" in config/config.json
[build:csp]   https://www.googletagmanager.com
[build:csp]     Add it to "Trusted script sources" in the SharePoint admin center: src/analytics.ts
```

It does this in development and production builds. In `heft start` and `heft build-watch`, it writes the list again only when it changes.

## Options

| Option | Type | Default | What it does |
| --- | --- | --- | --- |
| `declared` | `string[]` | none | Origins that the solution may load scripts from. A script origin that is not in the list fails the build, in every kind of build. An empty list allows none of the origins that the plugin finds. Without this option, the plugin only reports |

An option with the wrong name or type fails the build, and so does an entry that is not an origin.

### How to write an origin

| Entry | Allows |
| --- | --- |
| `https://cdn.example.com` | That host on `https`. A `/` at the end makes no difference |
| `cdn.example.com` | The same |
| `*.example.com`, `https://*.example.com` | Every host under `example.com`, and not `example.com` itself |
| `https://cdn.example.com:8443` | That host on that port only |
| `http://cdn.example.com` | That host on `http` and `https` |

- Entries have no path. SharePoint accepts sources with a path, such as `https://cdn.jsdelivr.net/npm/`, and the plugin compares only origins. So a build can pass when the tenant trusts another folder of the same host
- `*` and `*.com` fail the build. SharePoint does not accept them
- The option does not change the tenant. It only tells the plugin what you expect
- Declare every origin in the list, also one that SharePoint adds by itself
- An entry that the plugin does not find in the bundles is named in the output, and does not fail the build. Keep it when the solution loads it at run time

### What it finds

| Where | What SharePoint does |
| --- | --- |
| `externals` in `config/config.json`, when a bundle imports them | Adds the address to "Trusted script sources" when the solution is installed |
| `cdnBasePath` in `config/write-manifests.json`, when `includeClientSideAssets` in `config/package-solution.json` is not `true` | The same |
| Code in the bundles that loads a script, also in npm packages | Nothing. A person must add it |

In code, the plugin finds an address when the same file has at least the complete host, in:

- A call such as `SPComponentLoader.loadScript(…)`, `$.getScript(…)` or `importScripts(…)`, and a dynamic `import(…)`
- The `src` of an element from `createElement('script')`, and a `<script src="…">` tag in a text
- A text that is the address of a `.js` or `.mjs` file, whatever the code does with it

The address can be a template string, a constant, a field of a class, a value of an enum or of an object in the same file. It can also be an argument of a function in that file that loads scripts, when the plugin can follow it.

Links and addresses of APIs are not script origins, so they are not in the list. It shows only origins, and never the rest of an address, which can have a key in it.

Some origins belong to Microsoft, and are in the policy that its documentation shows as an example, such as `https://js.monitor.azure.com`. For these, the plugin says that SharePoint Online allows them by default. Check that in your tenant, because Microsoft can change the policy.

### What it cannot find

- An address that comes from a web part property, a list, a service or another file, or whose host is put together at run time
- Many addresses that are passed through a function or an object: `loadScript(id, url)` and `loadScript({ url })` of a package, `$.ajax({ dataType: 'script' })`, a list with `forEach`, or what a function or a getter returns
- An address that a file passes to a helper in another file, such as `addTag('https://…')` where `addTag` comes from `./addTag`. The plugin reads each file on its own. It still finds an address that ends in `.js`, and one that goes to a function with a name such as `loadScript`
- An address that is passed to a helper which uses it for a link, an image or a style sheet too, unless it ends in `.js`. The plugin cannot tell which one the call loads
- Many addresses in a package's own loader, such as `@googlemaps/js-api-loader` and `@monaco-editor/loader`. Look in the documentation of a package that loads something from a CDN
- Scripts that another script loads after it runs. A tag manager does that, for example
- Code in the files of `externals`, and in files that webpack does not read, such as those in `loc`
- Inline scripts, such as `onclick="…"` or a `<script>` block without `src`. SharePoint blocks them, whatever the tenant trusts. `eval` is allowed

So test the installed solution on a modern page too. The browser's console names each script that the policy blocks.

## Examples

Fail the build when a new origin comes in, for example with an npm package. In `config/heft.json`:

```json
"taskPlugin": {
  "pluginPackage": "@andrewconnell/heft-csp-plugin",
  "options": {
    "declared": ["https://cdn.jsdelivr.net", "https://www.googletagmanager.com"]
  }
}
```

Fail the build for every script origin that the plugin finds. This does not prove that the solution loads no scripts from elsewhere, because of [what it cannot find](#what-it-cannot-find):

```json
"options": {
  "declared": []
}
```

A SharePoint administrator can add an origin in the SharePoint admin center, in Advanced > Script sources, or with the SharePoint Online Management Shell. This changes the policy for the whole tenant, so use the most exact address that works. End a folder with a slash:

```powershell
Add-SPOContentSecurityPolicy -Source "https://cdn.jsdelivr.net/npm/"
```

## Troubleshooting

- **`The bundles load scripts from …, which is not in the "declared" option`** The message names the files or settings that need the origin. Add it to `declared`, or remove what loads it. The error is part of webpack's result, so it starts with `[build:webpack]`.
- **`The "declared" option has "…"`** The entry is not an origin. The message says why.
- **`In the "declared" option, and not found in the bundles: …`** Nothing in the build needs these entries. Remove them, unless the solution loads them at run time.
- **`Add a slash to the end of "cdnBasePath" …`** SharePoint adds the address as it is, and an address of a folder must end with a slash. If the solution is installed already, correct the entry in the SharePoint admin center too.
- **`Change the address to https …`** SharePoint pages use `https`, and browsers block scripts from an `http` address there. Trusting the origin in SharePoint does not help.
- **`Could not read config/…`** The file is not valid JSON. The plugin needs it to know where the bundles are loaded from.
- **`Could not read the code of …`** The file has code that the plugin does not understand. The build passes. Look for scripts in that file yourself.
- **`Did not look for script origins: webpack has errors`** Fix the errors of webpack first.
- **`Nothing to check: this phase has no webpack task …`** The build passes. Move the task to the phase that runs webpack, which is `build` in SPFx projects.
- **An origin is in the list, and the solution never loads it.** The bundle has the address, maybe in a part of a package that you do not use. A production build leaves out more unused code, so its list can be shorter. You do not have to add the origin in SharePoint. If `declared` is set, add it there.
- **SharePoint blocks a script from an origin that SharePoint adds by itself.** Check that it is in "Trusted script sources". Microsoft's documentation says when SharePoint adds sources, and how to add them again.
- **The list does not change after you edit a file in `config`, while `heft start` runs.** Start it again.

## FAQ

### Does the CSP plugin change the Content Security Policy of my SharePoint tenant?

No. `@andrewconnell/heft-csp-plugin` only reads the result of the build, and lists the origins that the bundles of a SharePoint Framework (SPFx) solution load scripts from. Its `declared` option does not change the tenant, and only tells the plugin what you expect.

A SharePoint administrator adds an origin to "Trusted script sources" in the SharePoint admin center, or with the SharePoint Online Management Shell.

### Does the CSP plugin fail the build, or does it only report?

Without options, `@andrewconnell/heft-csp-plugin` only reports the script origins that it finds. With the `declared` option, a script origin that is not in the list fails the build, in every kind of build.

### Does the CSP plugin find every script that an SPFx solution loads?

No. `@andrewconnell/heft-csp-plugin` reads the result of the build, so it cannot see an address that is put together at run time, and can miss one that goes through a function, an object or a package's own loader. An empty list is no proof that the solution loads no scripts.

Test the installed solution on a modern page too. The browser's console names each script that the policy blocks.

### Does the CSP plugin connect to the origins that it lists?

No. `@andrewconnell/heft-csp-plugin` contacts none of the origins and collects no data. Its output shows only origins, and never the rest of an address, which can have a key in it.

### Does the CSP plugin run in watch mode and in production builds?

Yes. `@andrewconnell/heft-csp-plugin` lists the script origins in development and production builds. In `heft start` and `heft build-watch`, it writes the list again only when it changes.

## Supported versions

- SPFx 1.22 to 1.24
- Node.js 22.22.2 or later, and 24.15.0 or later. SPFx 1.22 supports Node.js 22 only
