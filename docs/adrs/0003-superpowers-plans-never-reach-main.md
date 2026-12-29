---
number: "0003"
title: Superpowers plans never reach main
status: Accepted
approval_date: 2026-12-29
---

# Superpowers plans never reach main

## Context

A plan is a step-by-step script for one pull request. Once that lands, the plan drifts from the code but still looks current, and searches return its old paths and snippets.

### Options considered

**Option 1: delete the plan in the pull request before merging (chosen)**

- Pros: `main` holds only live code and docs, and the plan stays in the pull request's commits
- Cons: reading an old plan takes a trip to the pull request

**Option 2: keep plans on `main`, marked historical**

- Pros: nothing to remember
- Cons: they still pollute searches

**Option 3: never commit plans**

- Pros: nothing to clean up
- Cons: reviewers cannot see the plan

## Decision

Option 1, as in Zonekeeper.

- Specs stay on `main`. Only `docs/superpowers/plans/` is emptied
- Docs link to the pull request, not to the plan

## Consequences

**Positive**

- Searches of `main` return current text

**Trade-offs**

- One more commit before a merge that carries a plan

## References

- Rule: `.claude/rules/SUPERPOWERS.md`, section 4
