# Issue batch for approval

Draft of every GitHub issue in the rollout. Nothing has been created. Approving this file approves each issue's design, including the option names and defaults, so agents can build without asking again. Letters are placeholders for issue numbers.

Design: `docs/superpowers/specs/20261228-plugin-rollout-design.md`

## Epic

**Heft plugins rollout** (`type:epic`). Links to the design and tracks every issue below as a sub-issue.

## Phases 1 to 3, and 5

| ID | Title | Blocked by | Done when |
|---|---|---|---|
| A1 | Remove telemetry | | Plan, task 1. `main` installs from a clean clone again |
| A2 | Update dependencies | A1 | Plan, tasks 2 and 3 |
| B1 | **Andrew:** repo and npm setup | | Release-please app and key, rulesets that let agents merge once checks pass, npm publishing environment, GitHub Pages |
| B2 | Rename packages, folders and metadata | A2 | `@andrewconnell` scope, folders without `heft-`, versions at `0.1.0`, metadata points to this repo |
| B3 | Port the Claude setup from Zonekeeper | A2 | `CLAUDE.md`, rules, ADR template and first ADRs, issue templates, labels |
| B4 | Pull request checks (existing #4, edited) | A2 | Build, tests, commit title, workflow lint, no install scripts or telemetry, pinned actions |
| B5 | Release automation | B1, B2, B4 | One release pull request per package. The same workflow publishes. A dry run packs stylelint |
| B6 | Plugin template | B2, B3 | An agent can copy it and get a plugin that builds, tests and packs |
| C1 | **Andrew:** decide where plugin rules live and how they are enforced (`decision`) | | Recorded as an ADR. Tabled for now |
| C2 | Test project harness | B4 | Shared SPFx base and a script that packs a plugin, installs it, builds the pass and fail cases, and checks both. Weekly SPFx 1.22 run |
| C3 | Finish the stylelint plugin | B5, B6, C1, C2 | See below |
| C4 | Root and plugin README files (existing #3, edited) | B2 | Root README lists the plugins and says they collect no data |
| C5 | Site: catalog, search and plugin pages | B2 | Pages generated from package files. Fits phones, and light and dark mode |
| C6 | Site: agent files | C3, C5 | Root `llms.txt`, one runbook per plugin, markdown pages, JSON catalog, readiness scans |
| C7 | Site: deploy, Ahrefs and monitoring | B1, C5 | Live at `heftplugins.andrewconnell.com`. Andrew adds the DNS record |
| C8 | **Andrew:** retire the `@voitanos` packages | C3 | Both packages deprecated with the new name, Application Insights resource off |
| F1 | Launch article for `andrewconnell.com` | C7, waves A and B | Draft for Andrew to publish |
| F2 | PnP blog copy | F1 | Pull request to `pnp/blog` with `canonicalUrl` |
| F3 | Update existing Heft articles | C3 | New package names |

**C3, stylelint.** Options: `files` (`["src/**/*.scss"]`), `configFile` (`.stylelintrc`), `failOn` (`error`, or `warning` or `never`). No config in the project: use a bundled standard SCSS config and say so. No matching files: say so and pass. Also covers its test project, README, agent runbook, and corrections to the template. Pass: a clean file. Fail: an invalid hex color.

## Phase 4: plugins

Every issue below also has these requirements:

- Meets the plugin rules, and has unit tests, a test project with the pass and fail case, a README and an agent runbook
- Runs in development and production builds unless it says otherwise, and in watch mode it runs again only when its inputs change
- An invalid option fails the build and names the option
- All are blocked by D1 (which is blocked by C3), except where noted

### Wave A

**D1. Webpack config dump** (idea 1). Writes the final webpack config as JSON, and proves the public webpack hook.
- Options: `outputFolder` (`temp/webpack/config`)
- Pass: the file exists, and names functions and plugins readably. Fail: the output path cannot be written
- If the hook does not work, label `decision` and stop every webpack plugin

### Wave B

**D2. Bundle analyzer** (2). Writes an HTML report. Never opens a browser or starts a server.
- Options: `outputFile` (`temp/bundle-analyzer/report.html`), `runIn` (`production`)
- Fail: `runIn` has an unknown value

**D3. Define** (3). Gives values to code at build time through DefinePlugin.
- Options: `prefix` (`WEBPACK__`), `map` (none), `envFile` (none), `required` (none)
- Values end up in the public bundle. The README and runbook say never to use it for secrets. The log lists names, never values
- Fail: a name in `required` is not set

**D4. Webpack plugin loader** (4). Adds any installed webpack plugin with JSON options.
- Options: `plugins` (`[]`), each with `package`, `export` and `options`
- Fail: a listed package is not installed

**D5. Bundle size guard** (5). Reports the size of each bundle, and the change from a saved baseline.
- Options: `limits` (none), `baselineFile` (none), `runIn` (`production`)
- Fail: a bundle over its limit

**D6. Path aliases** (6). Applies `paths` from `tsconfig.json` to webpack, and to Jest if the short test shows a way.
- Options: `tsconfig` (`tsconfig.json`)
- Fail: an alias points to a folder that does not exist

**D7. Dev server** (7). Sets the dev server's port and client settings.
- Options: `port`, `client` (both none, so it changes nothing)
- Runs only in `heft start`. Fail: the port is in use

**D8. Environment validator** (15). Checks required variables before the build starts. Not a webpack plugin, so blocked by C3 only.
- Options: `schemaFile` (`env.schema.json`), `envFile` (`.env`), `writeExample` (`false`)
- With no schema file it logs one line and passes. Fail: a required variable is missing. The message shows its name and not its value

### Wave C

**D9. Source maps** (8, 9). Creates production source maps.
- Options: `sourceMappingUrl` (none), `includeInPackage` (`false`)
- Test first: files can be added to the `.sppkg`. Fail: `includeInPackage` is on and there are no maps

**D10. Source map upload** (10). Uploads maps to private Azure Storage, then removes them from the output so they are not published. Blocked by D9. Live check by Andrew.
- Options: `accountUrl`, `container`, `pathPrefix`. Signs in through Azure Identity and takes no keys
- Runs in production only. Fail: the upload is refused, and the maps stay where they were

**D11. Sass source maps** (11). Restores Sass maps in development.
- Test first: SPFx's Sass step can be changed from outside. Fail: maps are missing from the bundle

**D12. App catalog deploy** (12). Uploads and deploys the `.sppkg`. Not a webpack plugin, so blocked by C3 only. Live check by Andrew.
- Options: `siteUrl`, `scope` (`tenant`, or `site`), `skipFeatureDeployment` (`false`)
- Does nothing without the `--deploy` flag. Fail: `--deploy` with no sign-in

**D13. Key Vault** (13). Loads listed secrets into environment variables for the build. Blocked by D8, which settles the loading order. Live check by Andrew.
- Options: `vaultUrl`, `secrets` (a map of variable to secret name), `overwrite` (`false`)
- Values are never logged or written. The README warns against using them with D3. Fail: a secret is not found

**D14. App Configuration** (14). As D13, for settings. Shares its code. Blocked by D13. Live check by Andrew.
- Options: `endpoint`, `settings`, `label` (none), `overwrite` (`false`)
- Fail: a setting is not found

### Wave D

Not webpack plugins except D19, so the others are blocked by C3 only.

**D15. ESLint** (17). Replaces the SPFx lint task with the project's own ESLint config.
- Options: `runIn` (`all`, or `development`, `production` or `none`), `failOn` (`error`)
- Test first: a project can turn off a task from Microsoft's rig. Fail: a lint error

**D16. SPFx doctor** (18, 21). Finds libraries that should be external, duplicate packages, SPFx version mismatches, and Sass problems.
- Options: `strict` (`false`), `ignore` (`[]`). Each finding has an ID and a fix. Fail: any finding when `strict` is on

**D17. License checker** (19). Reports the license of every production dependency.
- Options: `allowed` (none), `exceptions` (`[]`), `reportFile` (`temp/licenses.json`). Fail: a license not in `allowed`

**D18. API contract check** (20). Compares TypeScript types with a local OpenAPI file.
- Options: `contracts` (`[]`), each with `openApiFile`, `schema`, `typeFile` and `type`. Fail: a field is missing or has another type

**D19. Content Security Policy check** (22). Lists the external script origins that the bundles and manifests load from.
- Options: `declared` (none). Reports only, until `declared` is set. Fail: an origin that is not declared
- The README says it cannot see URLs that are built at run time

**D20. Build metrics** (26). Writes the duration and result of the build to a local file, and never sends it anywhere.
- Options: `outputFile` (`temp/build-metrics.json`), `history` (`50`). Fail: the file cannot be written

**D21. Version sync** (27). Checks that `package.json` and `package-solution.json` have the same version.
- Options: `fix` (`false`), `source` (`package.json`, or `git-tag`). Fail: the versions differ

**D22. Jest config for SPFx** (23, 24, 25). `@andrewconnell/jest-config-spfx`, with a `/react` entry point and mocks for SPFx modules that do not load in Jest.
- Fail: a failing test fails the build

### Wave E

**E1. Setup command** (30). `npx @andrewconnell/heft-plugins add <plugin>` installs a plugin and edits `config/heft.json`. Blocked by waves A and B.
- Keeps comments and existing entries, creates the file when it is missing, shows the change and asks first. `--yes` skips the question. Fail: `heft.json` cannot be read

**E2. Agent skill** (31). Picks the right plugin from the site's catalog and follows its runbook. Blocked by C6.

**E3. SPFx rig** (29). Microsoft's rig plus Stylelint, the doctor, version sync and build metrics, with their default options. Blocked by C3, D16, D20 and D21.
- Pass: a new SPFx project builds after changing only `rig.json`. Fail: a Stylelint error
