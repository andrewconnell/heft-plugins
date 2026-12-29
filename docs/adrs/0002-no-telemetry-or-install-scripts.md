---
number: "0002"
title: Plugins have no telemetry and no install scripts
status: Accepted
approval_date: 2026-12-29
---

# Plugins have no telemetry and no install scripts

## Context

The first plugin sent usage data to Application Insights, and showed a notice from a `postinstall` script. That script broke every clean install of this repo. Build tools that send data also need consent, a privacy policy and trust.

### Options considered

**Option 1: remove both, and count npm downloads instead (chosen)**

- Pros: nothing to consent to, nothing to break at install
- Cons: download counts include CI and mirrors, so they show trends and not users

**Option 2: make telemetry opt-in**

- Pros: real usage data from people who agree
- Cons: very few opt in, and the code and privacy work stay

**Option 3: keep it, with an opt-out**

- Pros: the most data
- Cons: a build plugin that reports on its user by default

## Decision

Option 1.

- No package sends data about its user
- No package has a `preinstall`, `install`, `postinstall` or `prepare` script
- A plugin makes network calls only when that is its purpose, such as uploading source maps
- The website has analytics. The plugins do not

## Consequences

**Positive**

- Installing a plugin runs no code
- The READMEs can say plainly that nothing is collected

**Trade-offs**

- There is no way to see which options people use

## References

- Design: [`issue-006-20261228-plugin-rollout-design.md`](../superpowers/specs/issue-006-20261228-plugin-rollout-design.md)
- Pull request: [#49](https://github.com/andrewconnell/heft-plugins/pull/49)
