---
number: "0018"
title: The Jest config mocks only what Microsoft does not publish
status: Accepted
---

# The Jest config mocks only what Microsoft does not publish

## Context

`@andrewconnell/jest-config-spfx` (#42) must let a test import and render a web part. #42 tried every SPFx module in the Jest of SPFx 1.22.2 and 1.24.2, and found four reasons why most of them do not load:

- They import `@msinternal/*` and `@ms/*`, more than 20 packages that are not on npm
- They read `DEBUG` and `DEPRECATED_UNIT_TEST`, which webpack sets in a build
- In 1.22, some import ES modules from the `lib` folder of another SPFx package
- Localized strings are names in `config/config.json`, and their files are AMD modules

With these four solved, every SPFx module loads, and Microsoft's own `MockWebPartContext` renders a web part.

### Options considered

**Option 1: keep SPFx real, and mock only the packages that are not published (chosen)**

- Pros: a test runs the same `BaseClientSideWebPart`, property pane fields and `ServiceScope` as SharePoint. A new SPFx version needs no new mocks for its public API
- Cons: slower, because loading SPFx takes a few seconds per test file. Depends on internals of SPFx

**Option 2: mock the public SPFx modules, such as `@microsoft/sp-webpart-base`**

- Pros: fast, and independent of SPFx's internals
- Cons: a copy of SPFx's API to maintain. A test can pass against a mock that does not behave as SPFx does

## Decision

Option 1.

- The config extends the one in SPFx's rig, so there is one Jest, and its reports stay
- Logging and feature flags do nothing. SPFx does not need their results
- `@ms/office-ui-fabric-react-bundle` is `@fluentui/react`, its public equivalent
- Every other unpublished package can be imported, and throws when it is called. The error says what to mock

## Consequences

**Positive**

- The config has no list of SPFx modules. A new unpublished package in a new SPFx version gets the mock that throws

**Trade-offs**

- What needs a SharePoint page, such as `Dialog`, still needs a mock in the test
- Only US English strings are used, or the first language when there is no English

**Follow-up**

- Microsoft may fix this in SPFx. When a new SPFx project can test a web part without this config, deprecate the package

## References

- Issue: #42
- Notes: [`packages/jest-config-spfx/CLAUDE.md`](../../packages/jest-config-spfx/CLAUDE.md)
