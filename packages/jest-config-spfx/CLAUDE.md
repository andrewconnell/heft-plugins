# CLAUDE.md

Notes for work on `@andrewconnell/jest-config-spfx`. The rules for every package are in [`PLUGIN.md`](../../.claude/rules/PLUGIN.md). This one is not a Heft plugin, so it has no `heft-plugin.json` and no options schema.

## Files

- `src/base.json`, `src/react.json`: the two configs. The build copies them to `lib/`, next to the files that they name
- `src/resolver.ts`: finds the modules with localized strings
- `src/stringsTransform.ts`: turns those AMD files into CommonJS
- `src/mocks/`: what stands in for Microsoft's packages. `stub.ts` has the two kinds: one does nothing, and one throws when it is called
- `src/reactSetup.ts`: loads the matchers of Testing Library

## Decisions

- **SPFx stays real, and only what Microsoft does not publish is mocked.** See ADR [0018](../../docs/adrs/0018-jest-mocks-only-what-microsoft-does-not-publish.md)
- **CommonJS, unlike the plugins.** Jest loads the mocks, the resolver and the transform with `require`, in the CommonJS world of `lib-commonjs`
- **`/lib/react.json` and not `/react`.** Heft finds a config with the `resolve` package, which does not read `exports` in `package.json`
- **A function goes to the mock that does nothing only when SPFx does not need its result.** Look at how SPFx uses it first. Everything else must throw, because a made-up result gives a test that passes for the wrong reason
- **The resolver looks at `config/config.json` before it asks Jest.** Jest 30 throws an error without a code when it does not find a module, so there is nothing to catch
- **The resolver repeats one rule of Heft's own resolver,** about `__mocks__`, because Jest takes only one

## Tests

The unit tests cover the files here. Whether SPFx works with them is tested in [`test-projects/jest-config-spfx`](../../test-projects/jest-config-spfx/), on both SPFx versions. After an SPFx update, look for new `@msinternal/` packages, and for new members of the ones that have a mock.
