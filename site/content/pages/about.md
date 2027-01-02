# About

Heft Plugins for SPFx is a catalog of free, open source plugins for [Heft](https://heft.rushstack.io/), the tool that builds SharePoint Framework (SPFx) projects. Each plugin is its own npm package. You install one, add a few lines to `config/heft.json`, and Microsoft's build stays as it is, with no patch files.

## Who is behind it

[Andrew Connell](https://www.andrewconnell.com/) builds and maintains the plugins and this site as an open source project under the [MIT license](https://github.com/andrewconnell/heft-plugins/blob/main/LICENSE). Development happens in the open [on GitHub](https://github.com/andrewconnell/heft-plugins), where every change, release and decision record can be read.

## What it is not

The plugins are not Microsoft products. Microsoft makes SharePoint Framework and Heft, and it does not make or support these plugins. For a problem with a plugin, open an issue in this project and not with Microsoft.

## How the plugins are made

Every plugin meets the same [rules](https://github.com/andrewconnell/heft-plugins/blob/main/.claude/rules/PLUGIN.md). Among them:

- It has no telemetry and no install script.
- With no options, it does not break a standard SPFx project.
- An option that is set but wrong fails the build, and the message names the option.
- It is tested in a real SPFx project, on the oldest and the newest SPFx version that it supports.
- It has a runbook that an AI agent can follow to add it to a project, and to undo that.

## This site

Each plugin's page is built from the README, the runbook and the options schema of its package, so the page and the package say the same. The version and the downloads come from npm when the site builds.
