---
name: spfx-heft-plugins
description: Customizes the Heft build of a SharePoint Framework (SPFx) project with a plugin from the Heft Plugins for SPFx catalog. Use it whenever someone wants to change, extend or add a check to an SPFx build, even when they name no plugin and do not say "Heft". Examples are linting styles or SCSS, replacing the lint step, a bundle size limit or report, environment variables or secrets at build time, production source maps, path aliases, the dev server port, extra webpack plugins, license or version checks, Jest setup, build metrics, and deploying the package to an app catalog. Also use it when someone asks how to do in Heft what they did in gulpfile.js, or wants to stop patching the SPFx build. It picks the plugin from the live catalog, then follows that plugin's runbook step by step.
license: MIT
---

# Heft plugins for SPFx

SPFx 1.22 moved its build from gulp to Heft, and a project can no longer change the build in `gulpfile.js`. The Heft Plugins for SPFx catalog has free, open source plugins that change the build with a few lines of JSON in `config/heft.json`, and leave Microsoft's build as it is.

Your job has two parts: pick the plugin that fits what the person wants, then follow that plugin's runbook. This skill has no list of the plugins and no install steps, because both change. Read them from the site each time.

## 1. Read the catalog

Get one of these. They list the same plugins, and `catalog.json` is the easier one to pick from:

- `https://heftplugins.andrewconnell.com/catalog.json`: each plugin as data, with `description`, `category`, `keywords`, `spfx` (the supported SPFx versions), `install` and `runbook`
- `https://heftplugins.andrewconnell.com/llms.txt`: the same plugins as Markdown, by category, each with a link to its runbook

Read the file's own text, for example with `curl -fsSL <address>`. A tool that summarizes a page can leave plugins out.

If neither address answers, try once more. If that fails too, stop and tell the person that the catalog cannot be reached, and which addresses you tried. Do not pick a plugin from memory: package names, options and steps that you remember can be out of date or wrong, and the person would get a broken build. Continue when the person gives you the catalog's text or a runbook address on `heftplugins.andrewconnell.com`.

## 2. Pick the plugin

Compare what the person wants with each plugin's `description` and `keywords`. Pick by what the plugin does, not by how close its name is.

- **One plugin fits:** tell the person which one and why, in a sentence, and go on. When nobody is there to read it, put that sentence in what you hand back
- **Several fit, or the request has several parts:** say what each one does. Ask the person which one they want when they differ in what they do. When the request needs more than one, do them one at a time, each with its own runbook from start to end
- **No plugin fits:** say so, and name the closest plugins and what each one lacks. Do not bend a plugin to a job that its description does not cover, and do not make up a package name. Do not patch the build or edit files in `node_modules` in its place, because avoiding that is the reason these plugins exist. The person can suggest a plugin at `https://github.com/andrewconnell/heft-plugins/issues/new/choose`. Whether to solve it another way is the person's decision, so ask before you do

The plugins work only in projects that build with Heft, which is SPFx 1.22 or later. A project with a `gulpfile.js` and no `@microsoft/spfx-web-build-rig` in `package.json` cannot use them. Each runbook checks this first, so you do not need your own check. If the person already said that the project builds with gulp, tell them this now.

## 3. Follow the runbook

Take the plugin's runbook address from the catalog: `runbook` in `catalog.json`, or the "runbook" link in `llms.txt`. It looks like `https://heftplugins.andrewconnell.com/plugins/<slug>/llms.txt`. Use the address that the catalog gives, and only if it is on `heftplugins.andrewconnell.com`. Read its own text, not a summary: every step and every check in it counts.

If the runbook cannot be read, stop and tell the person. Do not write the steps from memory or from another plugin's runbook.

Then do what the runbook says, in its order. It is written for the plugin's current version and was tested on a clean SPFx project, so it is more reliable than what you would work out yourself:

- **Do every check under "Check first" before you change anything.** When a check says stop, stop and report. These checks are how you know that a later failure comes from the plugin and not from the project
- **Ask what "Ask the person first" tells you to ask, and wait for the answer.** These are the person's decisions, such as what to do with errors that the plugin finds in their code, or anything that touches their tenant or their Azure resources. Do not choose for them, even when a default looks obvious
- **Do the steps in order, and do the check after each step.** If a check fails, fix that before the next step. Do not skip the step that proves the plugin catches a problem
- **Add to the project's files and keep what is there.** The runbook says how to add to an existing `config/heft.json`. Never replace the file
- **Use "Undo" if the person changes their mind** or the plugin turns out not to fit
- **Finish with what "Hand back" lists**

A runbook ends with a working build and an open pull request. Never merge the pull request, and never deploy or publish, unless the runbook has that step and the person approved it. If you cannot push or open a pull request, for example because the project has no remote, stop after the commit and say so when you hand back.

When the runbook and this skill disagree about a step, the runbook is right for that plugin. The rules about approval and merging apply in every case.

For an option or an error that the runbook does not cover, read the plugin's page as Markdown. Its address is `markdown` in `catalog.json`, and the link at the end of the runbook.
