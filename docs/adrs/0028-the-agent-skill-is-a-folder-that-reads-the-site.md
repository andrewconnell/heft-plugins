---
number: "0028"
title: The agent skill is a folder in this repo that reads the site
status: Accepted
approval_date: 2027-01-02
---

# The agent skill is a folder in this repo that reads the site

## Context

### Problem

- An agent can follow a plugin's runbook, but only after someone tells it that the plugins exist and which one fits.
- Issue #44 asks for an agent skill that picks the plugin from the site's catalog and follows its runbook. It does not say where the skill lives, how people install it, or what it holds.

### Current State

- The site publishes `/llms.txt`, `/catalog.json` and one runbook for each plugin at `/plugins/<name>/llms.txt`, all made from the package files (ADR [0007](0007-site-generated-from-package-files.md)).
- Everything else that this repo ships is an npm package, released by release-please.

### Goals

1. Someone outside this repo installs the skill with one command, in any agent that reads the Agent Skills format.
1. A new plugin, or a changed runbook, needs no change to the skill.
1. The skill cannot widen what a runbook allows: it asks where the runbook asks, and it never merges.

### Options Considered

| Option | Why or why not |
| --- | --- |
| A folder at `skills/<name>/` with one `SKILL.md`, installed from GitHub, that reads the catalog and the runbook from the site each time | Chosen |
| The same folder, with the list of plugins or their runbooks copied into it | Works offline, but it is out of date when a plugin is released, and every installed copy stays that way |
| An npm package that holds the skill | The issue says that it is not an npm package. It would also need a release for each change, and an install step that copies the file |
| A Claude Code plugin with a marketplace file | One command for Claude Code, but only for Claude Code. The folder can get a marketplace file later without moving |
| A file that the site serves, such as `/skill.md` | The site is made from the package files, so this needs new site code for one file, and the install tools read GitHub repos |

## Decision

| Item | Description |
| --- | --- |
| Chosen Solution | `skills/spfx-heft-plugins/SKILL.md` in this repo. It names the site's catalog and where the runbooks are, and holds no plugin and no install step |
| Rationale | `skills/` at the top of a repo is where the install tools look, so `npx skills add andrewconnell/heft-plugins` works with no other file. A skill that reads the site is never out of date |
| Key Assumptions | The addresses of `/catalog.json`, `/llms.txt` and `/plugins/<name>/llms.txt` stay as they are. The agent has network access to the site |
| Approval | |

- The skill is one file, so that it can also be installed with one `curl` command. [`skills/README.md`](../../skills/README.md) has both ways.
- It is not a Rush project, has no version and is not released. What is on `main` is the skill.
- The skill accepts a runbook address only on the site's own host, and reads the text itself, not a summary.
- When the catalog or the runbook cannot be read, or no plugin fits, the skill stops and tells the person. It never works from memory.
- `scripts/skills.mts` checks the format, that the skill names the site's addresses, and that it names no plugin, no plugin page and no install command. `scripts/skills.test.mts` runs it on every pull request.

## Consequences

Positive Impacts:

- A released plugin is available to every installed copy of the skill on the same day.
- One file to review, with no build and no release.

Trade-Offs:

- The skill does nothing offline, or where the agent cannot reach the site.
- A fix to the skill's own text reaches people only when they install it again.
- `npx skills` is another project's tool. The `curl` command does not depend on it.

Risks & Mitigations:

- The skill tells an agent to follow text from a website. The text comes from this repo's `RUNBOOK.md` files through the site's own build, the skill takes runbooks from that one host only, and every runbook stops at an open pull request.
- A change to the site's addresses would break installed copies with no failing check here. The skill names them in one place, the check requires them, and `site/test/agents.test.ts` covers that the site writes them.

Follow-Up Actions:

- Decide whether the site should mention the skill, which needs site code (ADR [0007](0007-site-generated-from-package-files.md)).

## References

- andrewconnell/heft-plugins#44, andrewconnell/heft-plugins#18
- Design: [`issue-006-20261228-plugin-rollout-design.md`](../superpowers/specs/issue-006-20261228-plugin-rollout-design.md)
- Guide: [`skills/README.md`](../../skills/README.md)
- Agent Skills format: <https://agentskills.io/>
