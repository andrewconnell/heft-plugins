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
- **Every loop has a limit that throws,** and never one that passes: `MAX_STEPS`, `MAX_LOOKUPS`, `MAX_VARIANTS`, `MAX_PARTS` and `MAX_DEPTH`. Arrays and tuples that contain themselves stop at the part that is already on the path
- **A discriminator adds a tag to its field,** an empty schema that stands for the keys of that choice. `getValue` combines it with the values of the field, and `divide` then makes one object for each value. This happens when the comparison needs it and not while a schema is read, because the field can lead back to the union. The same keys give the same tag, so that the comparison still sees equal pairs
- **`choices` of an object has every `$ref` that led to it through a `oneOf` or `anyOf`,** because a mapping can name a choice of a choice
- **Watch mode follows the files that TypeScript looked for and did not find,** so that an import is checked again when its file arrives

## Tests

Before you change the comparison, run it on a large public OpenAPI file, with types that `openapi-typescript` makes from the same file. They should fit. In January 2027, all 1,538 schemas of the Stripe API did, and 1,003 of the 1,027 of the GitHub API. Two more describe nothing. The rest are mistakes in that file, such as a required field that is not described, and types that the generator changes.
