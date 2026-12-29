# Plugin ideas

The idea list for the plugin rollout. The scope is decided in the [design](superpowers/specs/issue-006-20261228-plugin-rollout-design.md) and in the GitHub issues.

Sources: **Notes** is Andrew's own notes, **Community** is an open or recent issue in `SharePoint/sp-dev-docs`, and **Proposed** is a suggestion from the brainstorming session that Andrew has not yet accepted.

## Webpack

SPFx's own plugins change the webpack configuration by tapping `onConfigure` on `@rushstack/heft-webpack5-plugin`. These plugins would use the same public hook, with no patch file.

| # | Idea | What it does | Source |
|---|---|---|---|
| 1 | Webpack config dump | Writes the final generated config to `temp/webpack/config/webpack[.dev].json` for debugging | Notes |
| 2 | Bundle analyzer | Adds webpack-bundle-analyzer with options instead of a manual patch | Notes |
| 3 | Define | Maps environment variables to DefinePlugin values from JSON config: by prefix (default `WEBPACK__`), by explicit map, or from an env file. Also sets known values such as project name and folder | Notes |
| 4 | Generic webpack plugin loader | Adds any webpack plugin with options from JSON | Notes |
| 5 | Bundle size guard | Fails the build over a size limit and tracks the trend | Notes |
| 6 | Path aliases | Reads `paths` from `tsconfig.json` and applies them to webpack and Jest | Community #10609 |
| 7 | Dev server fixes | Configures the dev server client and port from JSON | Proposed |

## Source maps and deployment

| # | Idea | What it does | Source |
|---|---|---|---|
| 8 | Production source maps | Generates maps in production builds and sets the `sourceMappingURL` | Notes |
| 9 | Source maps in the package | Adds the maps to the `.sppkg`. Port of the existing `package-sourcemaps` gulp task | Notes |
| 10 | Source map upload | Uploads maps to private Azure Storage, for use with Application Insights | Notes |
| 11 | Sass source maps | Restores CSS and SCSS maps in development | Community #10831, #10466 |
| 12 | App catalog deploy | Uploads and deploys the `.sppkg` to a tenant or site app catalog | Proposed |

## Environment and secrets

| # | Idea | What it does | Source |
|---|---|---|---|
| 13 | Azure Key Vault | Loads secrets into environment variables through Azure Identity or the Azure CLI | Notes |
| 14 | Azure App Configuration | Loads settings into environment variables | Notes |
| 15 | Environment validator | Checks required variables and formats, fails early, generates `.env.example` | Notes |

## Quality

| # | Idea | What it does | Source |
|---|---|---|---|
| 16 | Stylelint | Exists. Needs real tests, configurable globs and a working `latest` release | Notes |
| 17 | ESLint | Replaces the default lint task: can be disabled or limited to dev or production, shared config with project overrides, same config in the IDE | Notes |
| 18 | SPFx doctor | Performance and health lint: libraries that should be externalized, duplicate dependencies, version mismatches | Notes |
| 19 | License checker | Allows only approved dependency licenses and writes a report | Notes |
| 20 | API contract check | Compares TypeScript types with an OpenAPI spec | Notes |
| 21 | Sass doctor | Flags hidden Sass deprecations and plain `.scss` files that get module typings but global CSS | Community #10832, #10834 |
| 22 | Content Security Policy check | Lists external script origins the solution needs and flags any not declared | Proposed |

## Testing

| # | Idea | What it does | Source |
|---|---|---|---|
| 23 | Jest config for SPFx | Shared Jest base config with coverage. Successor to `@voitanos/jest-preset-spfx` | Notes |
| 24 | Jest config for SPFx and React | The same, with Testing Library | Notes |
| 25 | SPFx Jest mocks | Stubs SPFx modules that fail to load under Jest | Community #11035 |

## Reporting and release

| # | Idea | What it does | Source |
|---|---|---|---|
| 26 | Build metrics | Records durations, environment and results to JSON | Notes |
| 27 | Version sync | Keeps `package.json` and `package-solution.json` versions aligned, from git tags or build type | Notes |

## Not plugins

| # | Idea | What it does | Source |
|---|---|---|---|
| 28 | Vite and Vitest rig | A replacement rig with a benchmark against webpack. **Not in this rollout** | Notes |
| 29 | All-in-one rig | A rig extending Microsoft's with these plugins already wired in | Proposed |
| 30 | Setup command | Edits `config/heft.json` to add a plugin | Proposed |
| 31 | Agent skill | Teaches coding agents to install and configure the plugins | Proposed |

## Repo groundwork

- Publish under the `@andrewconnell` scope and deprecate the `@voitanos` packages
- Fix the npm `latest` tag, and find out why `heft-stylelint-plugin@v0.1.0-beta.12` never reached npm
- Move to SPFx 1.24, current Rush and Heft, and Node.js 22 and 24
- Drop the `heft-` prefix from plugin folder names
- Shared Jest config, and JUnit and coverage output from CI
- PR build checks and commit message checks (#4)
- Root and plugin README files (#3)
- Shared plugin code and a plugin template
- A test harness that runs each plugin in a real SPFx build (see Test projects)
- Conventions, release tooling and ADRs carried over from Zonekeeper

## Site

Requested by Andrew. The details are proposals.

- A user-friendly site for browsing the plugins: search, filter by category, and one page per plugin with install steps, a `heft.json` snippet, options and supported SPFx versions
- Plugin pages generated from each package's README, `package.json` and options schema, so the site cannot drift from the code
- Reuse the Zonekeeper site tooling. That site is a single page, so the catalog and plugin pages are new work
- npm version and download counts on each plugin page
- Site analytics, under the shared cookie consent below

## Agent friendly

Requested by Andrew. The details are proposals.

- **Site:** `llms.txt`, a markdown version of every page, a machine-readable JSON catalog of the plugins, and the agent-readiness scans the other product sites run
- **Packages:** options schemas with a description on every property, error messages that state the fix, and an agent runbook for each plugin (see Agent runbooks)
- **Setup:** ideas 30 (setup command) and 31 (agent skill) belong here
- **Repo:** a `CLAUDE.md` and plugin template good enough for an agent to add a plugin unattended

## Submissions

**Decided by Andrew:** not in this rollout. People may be able to request features through GitHub issues later. Requests are never built automatically.

## Launch content

Requested by Andrew.

- An article on `andrewconnell.com`
- The article on the Microsoft 365 and Power Platform Community (PnP) blog, submitted as a pull request to `pnp/blog`. Existing posts there use `canonicalUrl`, so the PnP copy can point to the original
- Update the existing Heft articles to use the new package names and plugins

## Telemetry

**Decided by Andrew:** the plugins contain no telemetry of any kind, and the website does have analytics.

Removal from the codebase:

- Delete `packages/telemetry-core`, the stylelint plugin's telemetry calls and its `postinstall` script
- Delete `PRIVACY.md`, and state in the root README that the plugins collect nothing
- Remove the Application Insights connection string from the publish workflow and the repo variables
- Deprecate `@voitanos/heft-plugins-telemetry-core` on npm. Copies of the stylelint plugin that are already installed keep sending until they are upgraded or the Application Insights resource is turned off
- Add a check that fails the build if a plugin adds a telemetry dependency or an install script

Usage numbers come from npm download counts. They include CI installs and mirrors, so they show trends and not users.

## Shared cookie consent

**Decided by Andrew:** one consent choice covers `andrewconnell.com` and every project site, this one included. Each site runs Ahrefs, Cloudflare Web Analytics, Google Analytics 4, Microsoft Clarity and Application Insights.

The work is tracked in andrewconnell/andrewconnell.com#1869. This site needs its own Clarity project, a footer note on what the analytics are for, and a "Cookie Preferences" link. If the site is ready before that issue is done, it can launch with Ahrefs alone.

## Plugin rules

Requested by Andrew: one set of rules that every plugin must meet, so that agents can create new plugins easily. The rules are proposals. The stylelint plugin meets them first, and is corrected or the rule is changed where they do not fit.

**Before code**

- An issue states the problem, the options, what the plugin does on failure, and the pass and fail cases for its test project
- The issue says whether the plugin needs live Azure or Microsoft 365 resources

**Package**

- Uses the standard name, folder layout, `package.json` fields and `heft-plugin.json`
- No telemetry, no install scripts, and no network calls unless that is the plugin's purpose
- Heft is a peer dependency, and every other dependency has a stated reason

**Behavior**

- Works with no options in a standard SPFx project
- Every option is in the JSON schema with a description and a default
- Errors name the file or setting and say how to fix it
- Production and development builds, watch mode and incremental builds each have defined behavior
- Secrets are never logged or written to the build output

**Proof**

- Unit tests cover the plugin's logic, not only that it registers a hook
- Its SPFx test project has a passing and a failing case, and both are checked
- Tested on every supported SPFx and Node.js version

**Docs**

- README in the standard order: what it does, install, `heft.json` snippet, options, examples, troubleshooting
- The options table is generated from the schema
- Catalog metadata for the site: category, summary and supported versions
- Has an agent runbook (see Agent runbooks)

**Decided by Andrew:** the rules are in [`.claude/rules/PLUGIN.md`](../.claude/rules/PLUGIN.md), which replaces this list.

## Agent runbooks

Requested by Andrew: every plugin has its own agent runbook for adding it to a project, like the one each project site has. The details are proposals.

- Each runbook lives with its plugin, ships in the npm package and is served on the plugin's page of the site, for example `/plugins/stylelint/llms.txt`
- The site's root `llms.txt` lists the plugins, says when to use each one and links to its runbook
- Each plugin page has a prompt to copy that points an agent at the runbook, as the other project sites do
- Every runbook has the same parts: what it does and where it ends, what to check first (SPFx, Heft and Node.js versions, the rig, an existing `heft.json`), what needs the person's approval, the steps with a check after each, how to undo it, and what to hand back
- It ends with a working build and an open pull request for the person to review. It never merges
- It is safe to run again, and it adds to an existing `heft.json` instead of replacing it
- The install commands and `heft.json` snippet come from the same source as the README, so the two cannot disagree
- It is tested by having an agent follow it on a clean SPFx project

## Test projects

Requested by Andrew: every plugin has its own SPFx project that proves it works as intended. The details are proposals.

- One project per plugin in `test-projects/`, created from a shared SPFx base so that an SPFx upgrade is one change
- Each project installs the packed plugin, the way a user would, and not a link to the source
- Each project has a case that must pass and a case that must fail, and a script checks the build output for both
- CI runs the projects for the plugins that changed, and all of them on a schedule
- Plugins that need Azure or Microsoft 365 also get a manual check against live resources

The one test project today, `spfx-react-webpart`, does not use the stylelint plugin.

## Sequence

Andrew's order, with proposed changes marked.

1. Strip out telemetry and unused dependencies. **Proposed:** do this before the updates, so nothing is updated and then deleted.
1. Update the remaining dependencies: Rush, Heft, SPFx and Node.js.
1. Update `CLAUDE.md`, the Claude rules, CI and release automation. **Proposed:** settle the npm scope, folder names and plugin template here, because every later step copies them.
1. In parallel:
   - Build the project site on GitHub Pages at `heftplugins.andrewconnell.com`, with analytics
   - Finish the existing stylelint plugin, with its tests, test project, docs and agent runbook. It is the baseline for every other plugin, and the plugin rules are proven on it.
1. Build the other plugins, except the Vite rig (28). Starts once the stylelint plugin is merged. **Proposed:** one webpack plugin first to prove the shared hook, then the rest in parallel. The all-in-one rig (29) comes last.

## Watch list

- Ideas 11, 21 and 25 work around open Microsoft bugs, so a Microsoft fix could make them unnecessary.
- Ideas 10, 12, 13 and 14 need live Azure or Microsoft 365 resources to test end to end.
