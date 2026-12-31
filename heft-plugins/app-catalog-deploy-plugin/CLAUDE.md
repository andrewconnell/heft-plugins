# CLAUDE.md

Notes for work on `@andrewconnell/heft-app-catalog-deploy-plugin`. The rules for every plugin are in [`PLUGIN.md`](../../.claude/rules/PLUGIN.md), and the options are in [`README.md`](README.md).

## Files

- `src/AppCatalogDeployPlugin.ts`: what must be true before anything is sent, and the order of the steps
- `src/target.ts`: checks `siteUrl`, because a token goes there
- `src/signIn.ts`: gets a token from the CLI for Microsoft 365
- `src/solutionPackage.ts`: finds the `.sppkg`, refuses one that this build did not make, and recognizes a development bundle
- `src/appCatalog.ts`: the calls to SharePoint, and their errors

## Decisions

- **The sign-in is that of the CLI for Microsoft 365.** See ADR [0013](../../docs/adrs/0013-deploys-sign-in-with-the-cli-for-microsoft-365.md)
- **Nothing that came from outside is printed as it is.** Messages have a status, and a code or an id that matches a strict pattern. Never add the text of a response or what `m365` wrote
- **Every check that needs no network comes first,** and each error says whether something was uploaded
- **A development bundle needs two signs:** no hash in its name, and webpack's `!*** module ***!` comments. SPFx sets the hash with `--production` only, and webpack writes the comments in development mode only. Each sign alone can also be in a good package
- **The address of the tenant app catalog is read for both scopes,** from the site in `siteUrl`, because the account may have no access to the root site. An account that may not read it cannot deploy, and neither can anybody when the answer has no address and no `null`. Otherwise a wrong `scope` could write to a target that nobody checked
- **No `runIncremental`.** In watch mode Heft uses `run`, which refuses `--deploy`

## Tests

**A test must never run a real `m365` or reach a real address.** On a computer with a sign-in, that would be a deploy.

- `noRealCli.spec.util.ts` runs before each test file. It takes `PATH` and the home folder away from the real process, and stops when a new process still gets them. This holds whatever `signIn.ts` does
- `fakeSharePoint.spec.util.ts` adds the fake `m365`, a local server and a refusal of every other connection
- `fake/sharepoint.mts` does the same for the test project. It stops when the first `m365` on `PATH` is not the fake, and on Windows

Never remove one of these because another one seems to be enough.
