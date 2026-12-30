# Environment validator

Issue: #28. The issue is the approved design. This plan lists what it leaves open.

## Order

SPFx's `build` phase has six or more tasks with no dependencies, and the list differs between SPFx 1.22 and 1.24. A task in that phase would have to be named as a dependency of each one. Instead, the plugin runs in a phase of its own, `check-env`, and `build` gets `"phaseDependencies": ["check-env"]`. Heft appends that list to the rig's, skips `build` when `check-env` fails, and gives a `heft check-env` command.

## Behavior

- The real environment wins over `envFile`, also when it is empty. An empty value counts as not set
- A missing `envFile` is never an error. A missing `schemaFile` is one only when the option is set
- Ajv checks the schema (draft-07 or 2020-12) in strict mode. The plugin converts text to numbers and booleans itself, and writes its own messages
- `.env.example` is made from the schema only. An existing file is only added to
- Watch mode tracks the schema and the env file, and compares their text

## Tasks

1. Scaffold, options schema
1. `validate.ts` and its tests: schema problems, types, messages without values
1. `example.ts` and its tests
1. The plugin and its tests: files, options, watch mode
1. Test project on SPFx 1.24 and 1.22, and a real `build-watch`
1. README, RUNBOOK, CLAUDE.md, ADR for the phase
1. All checks, delete this plan, pull request
