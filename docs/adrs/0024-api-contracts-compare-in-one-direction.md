---
number: "0024"
title: API contracts compare in one direction
status: Proposed
---

# API contracts compare in one direction

## Context

The API contract plugin (#38) compares a TypeScript type with a schema in an OpenAPI file. The issue says that a field that is missing or has another type fails the build. It does not say what happens when one side is wider than the other. The plugin cannot know whether a type is for a request, a response or both.

### Options considered

**Option 1: what the API describes must fit the type (chosen)**

- Pros: finds what breaks code that reads a response, which is what most SPFx types are for. A type may be more careful than the API, such as `string | null`
- Cons: a request type that accepts too much passes

**Option 2: both must be the same**

- Pros: also finds request types that accept too much
- Cons: fails for harmless differences, such as a field that only the web part uses. People would turn the plugin off

**Option 3: an option that says request or response**

- Pros: exact for both
- Cons: a new option that the approved design does not have, and one more choice for each contract

## Decision

Option 1, with these exceptions that are listed in the output and do not fail the build:

- A field that is optional in the API and required in the type. Many APIs do not say what is required
- A `readOnly` or `writeOnly` field that the type does not have, and a `writeOnly` field that the type requires
- `string` or `number` in the API, and a list of values in the type

A field that the API has and the type does not always fails, also when it is optional, because the issue asks for it. `name?: unknown` leaves a field out.

## Consequences

**Positive**

- Types that `openapi-typescript` makes from the public Stripe API all fit, and so do 98% of those of the GitHub API

**Trade-offs**

- A field that is optional in the API and required in the type passes. The code can then read `undefined` where TypeScript says that there is a value. The output lists each such field with this consequence. Failing would stop most builds, because many APIs never say what is required
- `null` in the API and not in the type fails, also for a request type, where it is harmless
- A stricter rule later breaks builds that pass now, so it needs an option or a major version

## References

- Issue: #38
- Design: [`issue-006-20261228-plugin-rollout-design.md`](../superpowers/specs/issue-006-20261228-plugin-rollout-design.md)
