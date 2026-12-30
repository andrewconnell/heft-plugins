# Plan: bundle analyzer plugin

Issue: #22. The issue is the design. This plan lists the choices it leaves open.

## Choices

- `runIn` is `production` (default), `development` or `both`, the same as #25. `outputFile` must end in `.html`, so that a typo cannot overwrite another file
- The plugin adds a small webpack plugin in `onConfigure` (ADR 0008). It writes the report in webpack's `done` hook, because `onEmitStats` does not run in watch mode
- `webpack-bundle-analyzer` makes the report in `static` mode with `openAnalyzer: false`. It never gets the real compiler, only its `done` contract, so that its errors and messages come back to this plugin
- A report that cannot be written is added to the errors of the compilation. An error thrown in `done` would leave Heft's watch mode waiting
- One webpack config: `report.html`. A list of them: `report.1-<name>.html`, `report.2-<name>.html`. Several bundles in one config share a report
- No report when webpack has errors. In watch mode no new report when the hash of the build is the same

## Steps

1. Scaffold, dependencies, options schema
1. Unit tests on Microsoft's real webpack task: production, development, watch, lists, failures, no browser and no server
1. Code
1. SPFx test project, on 1.24 and 1.22, and a `heft start` by hand
1. README, RUNBOOK, ADR, checks, pull request
