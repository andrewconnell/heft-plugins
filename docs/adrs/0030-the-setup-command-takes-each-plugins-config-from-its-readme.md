---
number: "0030"
title: The setup command takes each plugin's config from its README
status: Accepted
approval_date: 2027-01-02
---

# The setup command takes each plugin's config from its README

## Context

The setup command (#43), `npx @andrewconnell/heft-plugins add <plugin>`, adds a plugin to a project's `config/heft.json`. What it must add is not the same for every plugin:

- Most plugins are a task in the `build` phase
- Four are a task in a phase of their own, and other phases must wait for that phase
- One is not a task: it goes in `heftPlugins`
- One replaces a task of Microsoft's rig, with `$taskPlugin.inheritanceType`
- One needs a second plugin, and a task that waits for `webpack`

Every plugin's README already shows all of this, as a complete `config/heft.json` in the first JSON block of its "Configure" section. The site and the runbook show the same block, and `scripts/plugin-rules.mts` compares the README's with the runbook's. The command is a published package, so it cannot read the repo when it runs.

### Options considered

**Option 1: a table in the command's package, kept by hand**

- Pros: simple to read
- Cons: a third copy of each plugin's config. A plugin whose README changes, and every new plugin, needs a second edit that nothing asks for. A wrong row breaks a user's build

**Option 2: the README of the installed plugin, read when the command runs**

- Pros: no list in the command. It fits the installed version, and a new plugin works without a release of the command
- Cons: the command must install before it can show the change, so it cannot ask first. It parses Markdown on the user's computer, where a README that it cannot read is found too late. It cannot say which plugins exist

**Option 3: a field for the config in each plugin's `package.json` or `heft-plugin.json`**

- Pros: data, not Markdown
- Cons: a second copy next to the README, and a field that neither npm nor Heft knows. It is also read after the install

**Option 4: a list in the command's package, generated from the READMEs, and a check that it is current (chosen)**

- Pros: the README stays the one place that says how to configure a plugin. The command knows every plugin before it changes anything, so it can show the change, ask, and fail early. A README that it cannot use fails the pull request that brings it, not a user's build
- Cons: a generated file is in the repo. A new plugin reaches users with the next release of the command

## Decision

Option 4, in the way of ADR [0026](0026-plugins-share-code-as-checked-copies.md).

- `scripts/setup-catalog.mts` writes `packages/heft-plugins/src/catalog.json`: for each folder in `heft-plugins/`, the package, its page, and the first JSON block under "Configure" in its README
- `scripts/setup-catalog.test.mts` fails every pull request where the file is not what the READMEs say. After a change to a "Configure" section, or with a new plugin, run `node scripts/setup-catalog.mts`
- The script leaves out every `options` next to a `pluginPackage`. The READMEs show example values there, such as a made-up address, which would break a build or send data to the wrong place. A plugin with no options never breaks a standard project (`PLUGIN.md`), and says which option to set
- The command installs every `@andrewconnell` package that the block loads. The script refuses a block that loads a package from somewhere else
- Packages in `packages/` are not in the list. They are not loaded from `config/heft.json`

## Consequences

**Positive**

- A plugin's README, its page, its runbook and the setup command cannot say different things
- A new plugin needs no code in the command
- The command needs no network of its own, and no Markdown parser

**Trade-offs**

- The first JSON block under "Configure" must be the plugin's whole `config/heft.json`. `PLUGIN.md` now says so
- A change to a "Configure" block changes a file in `packages/heft-plugins`, so release-please releases the command with the next `fix:` or `feat:` that does. That is wanted: the command's list is then current on npm
- A plugin is in the list before its first release. `npm install` then fails with `404`, and the command says that `config/heft.json` was not changed

**Risks**

- Someone edits `catalog.json` by hand. The test fails, and names the command to run
- A plugin that breaks a build without options would be added in that state. The plugin rules forbid it, and each plugin's test project has a case with no options

## References

- Issue #43, and idea 30 in [`docs/plugin-ideas.md`](../plugin-ideas.md)
- ADR [0007](0007-site-generated-from-package-files.md), the site from the same files
- ADR [0026](0026-plugins-share-code-as-checked-copies.md), copies that a check keeps the same
