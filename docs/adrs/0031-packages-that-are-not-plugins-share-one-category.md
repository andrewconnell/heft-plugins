---
number: "0031"
title: Packages that are not plugins share one category
status: Accepted
approval_date: 2027-01-02
---

# Packages that are not plugins share one category

## Context

### Problem

- Some published packages are not Heft plugins: the Jest config today, and the SPFx rig and the setup command in open pull requests. They live in `packages/`.
- The root README and the site listed them among the plugins, under a category that was made for plugins. The Jest config was the only row under "Testing", the rig went under `quality`, and the setup command needed a new `setup` category.
- Issue #159 asks for one group for these packages, apart from the plugin categories, that a check enforces.

### Current State

- A package names its `category` in `package.json` (ADR [0007](0007-site-generated-from-package-files.md)). `CATEGORIES` in `scripts/plugin-rules.mts` has the choices and their headings.
- The site's filter, its cards, `llms.txt`, the home page's `index.md`, `catalog.json` and the check of the root README all read that one value.

### Goals

1. One source of truth for which packages are in the group.
1. A package in `packages/` cannot land in a plugin category, and a plugin cannot land in the group.
1. As little special-casing as possible in the site and the scripts.

### Options Considered

| Option | Why or why not |
| --- | --- |
| One category value, `presets-and-tools`, that every package in `packages/` must name and no plugin may name | Chosen |
| The group comes from the folder: the site and the scripts ask whether a package is in `packages/`, and such a package has no `category`, or any one | Every reader of `category` needs a second rule for a package without one: the filter, the link from a package's page to its list, `catalog.json` and the check of the root README. `catalog.json` would need a new field, or would say that the Jest config is a `testing` plugin |
| A second field in `package.json`, such as `kind` | Two fields that a check has to keep in step with the folder, for what one value already says |

## Decision

| Item | Description |
| --- | --- |
| Chosen Solution | `PACKAGE_GROUP` in `scripts/plugin-rules.mts` is `presets-and-tools`, the last entry of `CATEGORIES`, with the heading "Presets and tools". The plugin rules require it for every package in `packages/`, and refuse it for every package in `heft-plugins/` |
| Rationale | The group is a category to everything that reads one, so the filter, the page's link to its list, `llms.txt` and `catalog.json` work with no change to their data. Only the order and the heading differ, and they are in one place each |
| Key Assumptions | Every package in `packages/` fits one group. When there are enough of them to split, the group becomes more than one value, and the check changes with it |
| Approval | |

- The folder still decides what a package is. The category says it to the readers, and the check keeps the two the same.
- Root README: the group is the section `## Presets and tools`, after `## Plugins`. `scripts/root-readme.mts` looks for a released package's row there, and for a plugin's row under the `###` heading of its category. A category with no rows has no heading.
- Site: the catalog marks the group's category with `notPlugins`, and lists its packages after the plugins. The home page shows them in their own section, with their own filter after the categories, and counts them apart. `llms.txt` and the home page's `index.md` name the group after the categories.
- `catalog.json` keeps its fields. A package in the group has `"category": "presets-and-tools"`, inside `plugins`.
- "Testing" stays in `CATEGORIES`, for a plugin that fits it.

## Consequences

Positive Impacts:

- A new package in `packages/` needs one line in its `package.json`, and no change in `site/`.
- A wrong category fails on the pull request that adds it, with a message that names the right one.

Trade-Offs:

- The list in `catalog.json` is still named `plugins`, and the pages of these packages are still under `/plugins/`. Renaming either breaks the skill and every link.
- The page of one package, its install command and its agent prompt still use the words of a plugin's page.

Risks & Mitigations:

- An agent that reads `catalog.json` could treat a preset as a Heft plugin. Its category and its description say what it is, and its runbook has the steps, which differ from a plugin's.

## References

- Issue #159
- ADR [0001](0001-plugin-rules-in-one-file.md), ADR [0007](0007-site-generated-from-package-files.md)
