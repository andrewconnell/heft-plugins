---
number: "0001"
title: Plugin rules live in one rules file, enforced by checks and review
status: Accepted
approval_date: 2026-12-29
---

# Plugin rules live in one rules file, enforced by checks and review

## Context

Agents will build more than twenty plugins, mostly unattended. They need one set of rules for options, behavior, tests and docs, and something has to notice when a plugin does not meet them.

### Options considered

**Option 1: one rules file, `.claude/rules/PLUGIN.md`, with checks for what a script can test (chosen)**

- Pros: agents load it with the other rules, and it sits next to the code it governs
- Cons: rules that need judgment still depend on review

**Option 2: rules in each issue**

- Pros: every issue is complete on its own
- Cons: twenty copies that drift apart

**Option 3: only automated checks**

- Pros: nothing depends on a reader
- Cons: most rules, such as clear errors, cannot be tested by a script

## Decision

Option 1. The stylelint plugin meets the rules first. Where they do not fit it, the rules change.

- Pull request checks enforce the rules that a script can test (#4)
- The rest are part of the review that every plugin pull request gets before it merges
- A rule changes in the pull request that needs the change, with the reason

## Consequences

**Positive**

- A new plugin starts from one file
- A rule change shows up in the history

**Trade-offs**

- The file has to be kept in step with the checks

## References

- Design: [`issue-006-20261228-plugin-rollout-design.md`](../superpowers/specs/issue-006-20261228-plugin-rollout-design.md)
- Issue: #14
