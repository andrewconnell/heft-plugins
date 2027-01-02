## FAQ

### What is a Heft plugin for SPFx?

[Heft](https://heft.rushstack.io/) is the tool that builds SharePoint Framework (SPFx) projects. A Heft plugin adds a step to that build, such as a check, a report or a change to the webpack config. Each plugin in this catalog is its own npm package.

### Why do SPFx projects need these plugins?

SPFx moved its build from gulp to Heft, and developers lost the build customization that `gulpfile.js` gave them. These plugins bring it back. You set options in JSON, and Microsoft's build stays as it is, with no patch files.

### How do I add a plugin to an SPFx project?

Install the plugin's npm package as a development dependency, then add a few lines to `config/heft.json`. Each plugin's page has the install command, the lines to add and every option. It also has a runbook that an AI agent can follow to add the plugin to a project, and to undo that.

### Are the plugins free?

Yes. The plugins are free and open source, under the [MIT license](https://github.com/andrewconnell/heft-plugins/blob/main/LICENSE). The code of every plugin is [on GitHub](https://github.com/andrewconnell/heft-plugins).

### Are the plugins made or supported by Microsoft?

No. Microsoft makes SharePoint Framework and Heft, and it does not make or support these plugins. [Andrew Connell](https://www.andrewconnell.com/) builds and maintains them as an open source project. For a problem with a plugin, open an issue [in this project](https://github.com/andrewconnell/heft-plugins/issues) and not with Microsoft.

### Do the plugins collect telemetry?

No. Every plugin meets the same [rules](https://github.com/andrewconnell/heft-plugins/blob/main/.claude/rules/PLUGIN.md), and one of them is that a plugin has no telemetry and no install script.
