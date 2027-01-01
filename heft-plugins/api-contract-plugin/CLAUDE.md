# CLAUDE.md

Notes for work on `@andrewconnell/heft-api-contract-plugin`. The rules for every plugin are in [`PLUGIN.md`](../../.claude/rules/PLUGIN.md), and the options are in [`README.md`](README.md).

## Files

- `src/ApiContractPlugin.ts`: checks the options, writes the messages, and connects to Heft
- `src/openApi.ts`: reads the OpenAPI file, and turns a schema into the kinds of value that the API can send
- `src/typeReader.ts`: reads types with the project's TypeScript, and turns a type into the kinds of value that it accepts
- `src/compare.ts`: compares the two

## Decisions

- **What the API describes must fit the type,** and not the other way around. See ADR [0024](../../docs/adrs/0024-api-contracts-compare-in-one-direction.md)
- **TypeScript is the project's own,** found with `rigPackageResolver` as Heft's TypeScript task does. It is loaded at run time, so import only types from `typescript`
- **`strictNullChecks` is always on for the reader.** Otherwise TypeScript drops every `null` from a type. When the project has it off, `null` is only listed
- **Each pair of schema and type is compared once,** in a graph, and `_settle` then decides what fits. A recursive comparison took minutes on a large API where everything refers to everything. For this, `_readRef` and `_objects` return the same object for the same input
- **Parts of a union are joined only for one API object and a discriminated union.** With `oneOf` in the API, joining would hide that a field is in the wrong part
- **An unresolved type is an `any` with the internal name `error`.** There is no public way to tell the two apart
- **A new keyword of OpenAPI that can add a field or change a type goes in `NOT_COMPARED`,** until the plugin can compare it. It must never pass without a message
- **Watch mode follows the files that TypeScript looked for and did not find,** so that an import is checked again when its file arrives

## Tests

Before you change the comparison, run it on a large public OpenAPI file, with types that `openapi-typescript` makes from the same file. They should fit. In January 2027, all 1,538 schemas of the Stripe API did, and 1,004 of the 1,027 of the GitHub API. The rest are mistakes in that file, such as a required field that is not described, and types that the generator changes.
