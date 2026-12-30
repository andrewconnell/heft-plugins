# CLAUDE.md

Notes for work on `@andrewconnell/heft-app-catalog-deploy-plugin`. The rules for every plugin are in [`PLUGIN.md`](../../.claude/rules/PLUGIN.md), and the options are in [`README.md`](README.md).

## Files

- `src/AppCatalogDeployPlugin.ts`: what must be true before anything is sent, and the order of the steps
- `src/target.ts`: checks `siteUrl`, because a token goes there
- `src/signIn.ts`: gets a token from the CLI for Microsoft 365
- `src/solutionPackage.ts`: finds the `.sppkg`, and refuses one that this build did not make
- `src/appCatalog.ts`: the calls to SharePoint, and their errors

## Decisions

- **The sign-in is that of the CLI for Microsoft 365.** See ADR [0013](../../docs/adrs/0013-deploys-sign-in-with-the-cli-for-microsoft-365.md)
- **Nothing that came from outside is printed as it is.** Messages have a status, and a code or an id that matches a strict pattern. Never add the text of a response or what `m365` wrote
- **Every check that needs no network comes first,** and each error says whether something was uploaded
- **No `runIncremental`.** In watch mode Heft uses `run`, which refuses `--deploy`

## Tests

**A test must never run a real `m365` or reach a real address.** `fakeSharePoint.spec.util.ts` replaces `PATH`, `fetch` and the sockets, and `fake/sharepoint.mts` does it for the test project. Jest gives tests a copy of `process.env`, so `signIn.ts` must keep passing `env: process.env`. Without it, the tests would use the `PATH` of your computer.

When you change `signIn.ts` or the fakes, run the tests with an empty `HOME` and a `PATH` without `m365` first.
