# Jest config for SPFx (#42)

## Findings on SPFx 1.22.2 and 1.24.2

- `npm run build` runs `heft test --clean --production`. The rig runs Jest (29 in 1.22, 30 in 1.24) with jsdom on the CommonJS output in `lib-commonjs`, and collects coverage already
- The SPFx packages do load, except for four things: the `@msinternal/*` and `@ms/*` packages that Microsoft does not publish, the webpack constants `DEBUG` and `DEPRECATED_UNIT_TEST`, the ES modules behind `@microsoft/sp-*/lib/` in 1.22, and the string modules in `config/config.json`
- Microsoft's packages include `MockWebPartContext`, so a test can render a real web part

## Design

- A JSON config that extends the config of Microsoft's rig, and `/react`, which adds the jest-dom matchers
- Mock only the unpublished packages. The real SPFx modules run. A mock without a result does nothing, and every other unpublished function throws and says what to mock
- A resolver finds string modules through `config/config.json`, and a transform turns those AMD files into CommonJS

## Tasks

1. Package: config, mocks, resolver, transform, with unit tests
1. `scripts/test-project.mts`: let a test project install more packages, because `/react` needs Testing Library. In a commit of its own, with a test
1. Test project: web part without React, web part with React, failing test, on 1.24 and 1.22
1. README, RUNBOOK, ADR 0018
1. All checks, delete this plan, pull request
