# Agent skill

`spfx-heft-plugins` is an [agent skill](https://agentskills.io/) for coding agents such as Claude Code. With it, you ask for a change to the build of a SharePoint Framework (SPFx) project in your own words, and the agent adds the plugin that does it.

## What it does

1. It starts when you ask to change, extend or add a check to an SPFx build. You do not need to name a plugin
1. It reads the [catalog](https://heftplugins.andrewconnell.com/catalog.json) on the site, and picks the plugin that fits
1. It reads that plugin's runbook, and follows it: the checks before a change, the questions for you, each step with its check, and the pull request at the end

The skill has no list of the plugins and no install steps. It reads both from the site each time, so a new plugin or a changed step needs no new version of the skill. It does need network access to `heftplugins.andrewconnell.com`.

It never merges a pull request, and it asks you wherever the runbook says to. When no plugin fits, or the site cannot be reached, it stops and tells you. It does not guess.

## Install

With the [`skills`](https://github.com/vercel-labs/skills) command, which knows where each agent keeps its skills:

```bash
npx skills add andrewconnell/heft-plugins
```

Or by hand. The skill is one file, [`skills/spfx-heft-plugins/SKILL.md`](spfx-heft-plugins/SKILL.md). Put it in a folder named `spfx-heft-plugins` where your agent reads skills. For Claude Code, and every project on your machine:

```bash
mkdir -p ~/.claude/skills/spfx-heft-plugins
curl -fsSL https://raw.githubusercontent.com/andrewconnell/heft-plugins/main/skills/spfx-heft-plugins/SKILL.md -o ~/.claude/skills/spfx-heft-plugins/SKILL.md
```

For one project, use `.claude/skills/spfx-heft-plugins/` in that project, and commit it so that the team has it.

To update it, run the same command again. To remove it, delete the folder.

## Use it

In an SPFx project, ask for what you want:

```text
Lint the SCSS of this project in every build.
```

```text
Fail the build when a bundle gets bigger than 500 KB.
```

The agent says which plugin it picked and why, then works through the runbook.

## Without the skill

An agent needs no skill to use the plugins. Point it at [`llms.txt`](https://heftplugins.andrewconnell.com/llms.txt), or at one plugin's runbook. See [For AI agents](https://github.com/andrewconnell/heft-plugins#for-ai-agents).

## Change the skill

`node --test scripts/skills.test.mts` checks the format of the skill, that it names the site's catalog and runbooks, and that it has no copy of the plugins. See ADR [0028](../docs/adrs/0028-the-agent-skill-is-a-folder-that-reads-the-site.md).
