---
number: "0019"
title: Path aliases are resolved in webpack and Jest
status: Proposed
---

# Path aliases are resolved in webpack and Jest

## Context

`@andrewconnell/heft-path-aliases-plugin` (#26) makes `paths` of `tsconfig.json` work in SPFx projects. TypeScript leaves the aliases in its output. Webpack bundles that output from `lib`, and Jest runs it from `lib-commonjs`, while `paths` points to `src`. `npm run build` runs the tests, so aliases that work only in webpack break the build of a project with tests.

The issue asked for a short experiment with Jest first. On SPFx 1.22.2 (Jest 29) and 1.24.2 (Jest 30), a resolver from the package works with one line in `config/jest.config.json`, for code, styles and images. Jest's plugin for Heft has no hook, so a Heft plugin cannot add that line itself.

### Options considered

**Option 1: a resolver plugin for webpack, and a resolver for Jest (chosen)**

- Pros: one list of aliases, and the rules of TypeScript in both. An import that no alias finds goes on to `node_modules`. The project's `resolve.alias` and `moduleNameMapper` win
- Cons: uses the names of steps in webpack's resolver. Jest needs a line in the project, and has room for only one resolver

**Option 2: `resolve.alias` for webpack, and `moduleNameMapper` for Jest**

- Pros: documented settings
- Cons: `resolve.alias` has other rules than TypeScript, applies to installed packages, and breaks an alias that only has types. `moduleNameMapper` is a second list to maintain by hand

**Option 3: replace the aliases in the compiled files**

- Pros: works for webpack, Jest and published `.d.ts` files at once
- Cons: changes the output of Microsoft's TypeScript task after it wrote it, in every round of watch mode, and makes its source maps wrong

## Decision

Option 1.

- Both resolvers share the code that reads `paths` and finds files
- The plugin writes the aliases to `temp/heft-path-aliases-plugin.json`, because Jest's resolver does not know the options in `heft.json`
- When `@andrewconnell/jest-config-spfx` is installed, the resolver hands over to the one in that package, so that localized strings keep working

## Consequences

**Positive**

- A project writes each alias once

**Trade-offs**

- `@andrewconnell/heft-path-aliases-plugin/jest-resolver` is in the Jest config of projects, so its name cannot change without a major version
- `lib/resolver.js` of `jest-config-spfx` must keep its place and its `sync` function
- The aliases stay in `lib`, also in its `.d.ts` files

**Follow-up**

- Newer versions of webpack read `tsconfig.json` themselves, and find the files in `src`. The plugin turns that off. When an SPFx version brings such a webpack, check that this is still right

## References

- Issue: #26
- Related: ADR [0008](0008-webpack-plugins-use-the-heft-accessor-hooks.md), ADR [0018](0018-jest-mocks-only-what-microsoft-does-not-publish.md)
