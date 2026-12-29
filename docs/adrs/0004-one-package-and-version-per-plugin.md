---
number: "0004"
title: One npm package and one version per plugin
status: Accepted
approval_date: 2026-12-29
---

# One npm package and one version per plugin

## Context

The repo will hold more than twenty plugins that people install separately. They were published under `@voitanos`, a company that has closed.

### Options considered

**Option 1: one package per plugin, each with its own version, under `@andrewconnell` (chosen)**

- Pros: people install only what they use, and a fix to one plugin releases one plugin
- Cons: each new package needs its first publish and npm setup by hand

**Option 2: one package with every plugin**

- Pros: one install and one release
- Cons: every user installs every plugin's dependencies

**Option 3: separate packages that share one version**

- Pros: simple to describe
- Cons: releases plugins that did not change

## Decision

Option 1.

- Packages are `@andrewconnell/heft-<name>-plugin`, in `heft-plugins/<name>-plugin`
- Versions start at `0.1.0`. A package reaches `1.0.0` when Andrew says so
- The `@voitanos` packages are deprecated once their replacement is published (#20)

## Consequences

**Positive**

- Small installs and small releases

**Trade-offs**

- Many packages to set up on npm, done in one sitting per wave

## References

- Design: [`issue-006-20261228-plugin-rollout-design.md`](../superpowers/specs/issue-006-20261228-plugin-rollout-design.md)
- Issue: #10
