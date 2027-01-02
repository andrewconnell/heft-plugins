# @andrewconnell/heft-dev-server-plugin

Sets the port and the client settings of the dev server in SharePoint Framework projects.

[Documentation](https://heftplugins.andrewconnell.com/plugins/dev-server/) · [Runbook for AI agents](https://heftplugins.andrewconnell.com/plugins/dev-server/llms.txt) · [All plugins](https://heftplugins.andrewconnell.com/)

`heft start` in a SharePoint Framework (SPFx) project serves your code from `https://localhost:4321`. This plugin gives each project its own port, so that two of them can run at the same time, and stops with a clear message when another program has the port. It also changes what the dev server's script does in the browser, such as how much it logs, which SPFx has no setting for. It collects no data.

## Install

The project must build with Heft, as new projects do from SPFx 1.22 on. A project that builds with gulp cannot use this plugin.

```bash
npm install --save-dev @andrewconnell/heft-dev-server-plugin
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
        "dev-server": {
          "taskPlugin": {
            "pluginPackage": "@andrewconnell/heft-dev-server-plugin",
            "options": {
              "port": 4400
            }
          }
        }
      }
    }
  }
}
```

If the file exists, add only the `dev-server` task to `phasesByName.build.tasksByName`.

Then run `npx heft start`. The output has the line `[build:dev-server] The dev server uses port 4400 in place of 4321.`, followed by the address of the page that opens. A line of SPFx above it, `Launching initial page: …`, still has the old port. SPFx writes it before a plugin can change the port, and that address is not used.

## Options

Options go in `options`, next to `pluginPackage`.

| Option | Type | Default | What it does |
| --- | --- | --- | --- |
| `port` | `integer` | none | The port of the dev server in `heft start`, from 1 to 65535. It wins over `port` in `config/serve.json`. Without it, the port of `config/serve.json` stays |
| `client` | `object` | none | Settings of the script that the dev server adds to the bundles, which reloads the page after a change. Each one replaces the value that SPFx sets |

The settings in `client`, which are those of [webpack's `devServer.client`](https://webpack.js.org/configuration/dev-server/#devserverclient):

| Setting | Type | Without it | What it does |
| --- | --- | --- | --- |
| `logging` | `string` | `"info"` | How much the script writes to the browser console: `none`, `error`, `warn`, `info`, `log` or `verbose` |
| `overlay` | `boolean` or `object` | `false` | Shows errors and warnings on top of the page. An object chooses which ones, with `errors`, `warnings` and `runtimeErrors`, and each one that it leaves out is on. `runtimeErrors` also shows errors in the code of SharePoint |
| `progress` | `boolean` | `false` | Writes the progress of each build to the browser console |
| `reconnect` | `boolean` or `integer` | `10` | How often the script tries to connect again after the dev server stops. `true` is without end, and `false` is never |
| `webSocketURL` | `string` | the host and port of the dev server | The full address that the script connects to, with the path, such as `wss://tunnel.example.com/ws`. It cannot have a user name, a password or a query string. Only needed when the browser reaches the dev server through another address |

Never put a secret in `webSocketURL`, such as a token in the path. The address is plain text in the bundles that `heft start` writes to `dist`. A query string is refused because it can hold a token, and because the dev server would drop it.

An option with the wrong name or type fails the build. Without options, the plugin changes nothing, and `heft start` has one line that names the options.

### `port` or `config/serve.json`

SPFx has a setting for the port too: `port` in `config/serve.json`. **The option of this plugin wins when both are set.** Use one of them, so that nobody changes the wrong one.

With `port` in `config/serve.json`, SPFx 1.22 to 1.24 change the port in all places but one. In `temp/build/manifests.js`, which tells the page where the code is, the first address of every component stays `https://localhost:4321/…`. The right address of your own components comes second, and some of the libraries have only the first one. So when another project runs on port 4321, the page can get files of that project. This plugin corrects the first address as well. To get only that, set `port` to the same number as in `config/serve.json`.

| Where the port is | `port` in `config/serve.json` | `port` of this plugin |
| --- | --- | --- |
| The dev server | Yes | Yes |
| The page that opens, and the query string in the output | Yes | Yes |
| The script that reloads the page | Yes | Yes |
| The first address of each component in the debug manifests | No, it stays 4321 | Yes |
| `heft build`, which writes the same manifests | Yes, except the first address | No, it keeps the port of `config/serve.json` |

The file still has port 4321 in later addresses of some components. They come from Microsoft's packages, and that is fine: the first address of each component, which the page tries first, has the right port.

The last row matters only if you serve the files of `heft build` with another server. `heft start` writes the manifests again.

`config/spfx-customize-webpack.js` and `config/webpack-patch.json` run after this plugin and can change its client settings. If one of them sets another port than `port`, `heft start` stops with an error, because the addresses would not fit.

The development certificate is for `localhost` and every port, so you do not need a new one.

### When the port is in use

If an option is set, the plugin looks for another program on the port before the dev server starts. When it finds one, `heft start` ends with exit code 1 and names the port.

SPFx alone ends with the stack of an `EADDRINUSE` error, and sometimes does not notice. `localhost` has two addresses, `127.0.0.1` and `::1`, and the dev server uses only one. Another program on the other address, or on macOS one that uses all addresses, does not stop it, and the browser can then reach the wrong one. The plugin checks both addresses.

### Development, production and watch mode

The plugin works only in `heft start`, also with `--production`. In `heft build` and `heft build-watch` it does nothing, and says so only with `--verbose`.

It changes the settings once, when `heft start` starts. After you change an option, stop `heft start` and start it again.

## Examples

Use a port for this project only, and keep the browser console quiet:

```json
"options": {
  "port": 4400,
  "client": {
    "logging": "warn"
  }
}
```

Show errors of webpack on top of the page, but no warnings and no errors of other code on the page:

```json
"options": {
  "client": {
    "overlay": {
      "warnings": false,
      "runtimeErrors": false
    }
  }
}
```

## Troubleshooting

Each of these errors ends `heft start`.

- **`Port … is in use on …`** Another program has the port, often a `heft start` in another window. Stop it, or set another `port`. To find it, run `lsof -nP -iTCP:4400 -sTCP:LISTEN` on macOS and Linux, or `Get-NetTCPConnection -LocalPort 4400` in PowerShell.
- **`This user may not open port …`** Ports below 1024 can need administrator rights. Use a higher one.
- **`… the project's own webpack changes set devServer.port to …`** Remove the port from `config/spfx-customize-webpack.js` or `config/webpack-patch.json`, or remove the `port` option.
- **`The "port" option … does not work with this version of SPFx: …`** SPFx has changed how it stores the port. Nothing was changed. Remove the option, set `port` in `config/serve.json`, and [open an issue](https://github.com/andrewconnell/heft-plugins/issues).
- **`… found no dev server settings of SPFx to change`:** the project has turned off the task `configure-webpack-serve` of Microsoft's rig, or another plugin removes its settings.
- **`Changed nothing: set the "port" or "client" option …`** The plugin has no options.
- **`Nothing to do: this phase has no webpack task …`** Move the task to the phase that runs webpack, which is `build` in SPFx projects.
- **`#/client/webSocketURL must match pattern …`** Use a full `ws://` or `wss://` address with a path, such as `wss://tunnel.example.com/ws`, and without a user name, a password, a query string or a `#`.
- **The page does not load your code, and its address has `debugManifestsFile=http%3A%2F%2F`:** `config/serve.json` does not have `"https": true`, so SPFx writes `http` in the address, but the dev server always uses `https`. Add `"https": true`.
- **The browser refuses the address with `ERR_UNSAFE_PORT`:** browsers block some ports, such as 6000 and 6666. Use another one.
- **The page still loads from the old port:** the address of the page has the port in its query, as `debugManifestsFile`. Open the page with the query string that `heft start` shows, and not from a bookmark.

## FAQ

### How do I run two SPFx projects with heft start at the same time?

Give each project its own port with the `port` option of `@andrewconnell/heft-dev-server-plugin`. Without it, `heft start` in a SharePoint Framework (SPFx) project serves the code from `https://localhost:4321`, or from the port in `config/serve.json`.

### What is the difference between the port option and the port in config/serve.json?

The `port` option of `@andrewconnell/heft-dev-server-plugin` wins when both are set. With `port` in `config/serve.json`, SPFx 1.22 to 1.24 leave the first address of every component in the debug manifests at `https://localhost:4321`, so when another project runs on port 4321, the page can get files of that project.

The plugin corrects that first address as well. `heft build` keeps the port of `config/serve.json`, which matters only if you serve its files with another server.

### Do I need a new development certificate when I change the port?

No. The development certificate of SPFx is for `localhost` and every port, so a port that `@andrewconnell/heft-dev-server-plugin` sets needs no new one.

### Does the dev server plugin change heft build or a production build?

`@andrewconnell/heft-dev-server-plugin` works only in `heft start`, also with `--production`. In `heft build` and `heft build-watch` it does nothing, and says so only with `--verbose`.

### What does the dev server plugin do when another program has the port?

If an option is set, `@andrewconnell/heft-dev-server-plugin` looks for another program on the port before the dev server starts. When it finds one, `heft start` ends with exit code 1 and names the port.

The plugin checks both addresses of `localhost`, `127.0.0.1` and `::1`. SPFx alone ends with the stack of an `EADDRINUSE` error, and sometimes does not notice, because the dev server uses only one of the two.

## Supported versions

- SPFx 1.22 to 1.24
- Node.js 22.22.2 or later, and 24.15.0 or later. SPFx 1.22 supports Node.js 22 only
