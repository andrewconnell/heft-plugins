---
number: "0005"
title: Agents merge every pull request except releases
status: Accepted
approval_date: 2026-12-29
---

# Agents merge every pull request except releases

## Context

The rollout is meant to run mostly unattended. If Andrew had to merge every pull request, agents would wait on him dozens of times.

### Options considered

**Option 1: agents merge, except release pull requests (chosen)**

- Pros: work keeps moving, and publishing stays a human decision
- Cons: a bad change can reach `main` before Andrew sees it

**Option 2: Andrew merges everything**

- Pros: a person sees each change
- Cons: the rollout stops whenever he is away

**Option 3: agents merge and release**

- Pros: fully unattended
- Cons: an agent's mistake reaches people's builds

## Decision

Option 1.

- An agent merges only when every check has finished and passed, and a second agent, which did not write the code, has reviewed the pull request and its findings are fixed
- Agents never bypass a check, weaken a test, or change the rulesets
- Agents build only issues that Andrew approved

## Consequences

**Positive**

- Unblocked issues never wait for a merge

**Trade-offs**

- `main` can hold a mistake until the next review. Nothing reaches npm without Andrew

## References

- Design: [`issue-006-20261228-plugin-rollout-design.md`](../superpowers/specs/issue-006-20261228-plugin-rollout-design.md)
