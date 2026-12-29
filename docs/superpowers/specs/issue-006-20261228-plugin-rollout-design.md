# Heft plugins rollout

- Status: Approved by Andrew, 2026-12-29
- Date: 2026-12-28
- Issue: #6
- Idea list: [plugin-ideas.md](../../plugin-ideas.md). Where the two disagree, this document wins

Decisions are marked **Andrew** when he made them. Everything else is a proposal that approving this document accepts, except the items under [Open](#open).

## Intent

Turn a repo with one unfinished plugin into a catalog of Heft plugins for SharePoint Framework (SPFx) developers, run like Zonekeeper, Slingshot and Purge or Keep. SPFx moved its build from gulp to Heft, and developers lost the easy build customization they had. These plugins give it back through JSON configuration, without patch files.

**Andrew's** way of working: capture every idea, turn the ideas into GitHub issues, then have agents build as much as possible unattended. The design therefore puts most of the effort into a baseline that agents can copy safely.

## Goals

- Every plugin installs with one command and one `heft.json` entry, and never breaks a standard SPFx project when it has no options (see [No options](#no-options))
- Every plugin has unit tests, its own SPFx test project, a README and an agent runbook (**Andrew**)
- An agent can take one plugin issue to a merged pull request without asking a question
- A site at `heftplugins.andrewconnell.com` where people and agents can find the right plugin (**Andrew**)
- A public launch: an article on `andrewconnell.com`, then on the PnP blog (**Andrew**)

## Non-goals

- The Vite and Vitest rig, idea 28 (**Andrew**)
- SPFx projects that still build with gulp
- General Heft projects. The plugins may work there, but only SPFx is tested
- Submissions from other people: no idea form, community listings or contributing page. Feature requests through GitHub issues may come later (**Andrew**)
- Moving GA4 or Clarity off `andrewconnell.com`, or building the shared cookie consent. That is andrewconnell/andrewconnell.com#1869

## Anti-goals

The project fails, even if it technically works, if:

- a plugin sends any data about its user, or runs an install script (**Andrew**: no telemetry in the plugins)
- a plugin prints a secret, or writes one to the build output without the developer asking for it by name
- the catalog is wide but the plugins are only proven by mocks
- a published version does not install or run, as npm `latest` does not today
- a runbook replaces someone's `heft.json` or merges its own pull request

## Constraints

- The repo is public. No client names, private notes, tenant names or secrets in code, issues or docs
- SPFx pins the build tools it ships with, so plugins must use the Heft and webpack that the SPFx project provides
- npm needs a person to publish the first version of each new package and to connect it to the release workflow
- Some plugins need live Azure or Microsoft 365 resources to prove end to end (ideas 10, 12, 13 and 14)

## Approaches

1. **One finished baseline, then many in parallel. Chosen by Andrew.** Clean the repo, finish stylelint completely, then fan out. The first new plugin comes later, but every later agent copies something proven.
1. **Many plugins at once.** Fastest to a long list. The same early mistakes in scope, layout, tests and docs would be repeated in every package. Rejected.
1. **A few plugins, released one at a time.** Lowest risk and least review. It does not match the goal of a large, mostly unattended rollout. Rejected.

For changing the webpack configuration there is one sensible way: the public `onConfigure` hook on `@rushstack/heft-webpack5-plugin`, which SPFx's own plugins use. This was read from Microsoft's code and has not been tried from a third-party plugin. Phase 4 starts with one webpack plugin to prove it. If the hook does not work, all webpack plugins stop until Andrew picks another way.

## Phase 1: Clean up

**Strip**

- Delete `packages/telemetry-core`, its version policy and its `rush.json` entry
- Delete the stylelint plugin's telemetry calls and `postinstall` script, and `PRIVACY.md`
- Delete the Application Insights steps and the `telemetry-core` tag from the publish workflow
- Remove other unused dependencies

**Update**

- Current Rush, pnpm, Heft, TypeScript and Jest, and SPFx 1.24 in the test project
- Node.js 22 and 24 in Rush and CI

**Done when** a clean clone installs, builds and tests on Node.js 22 and 24, and a search of the repo finds no telemetry code.

## Phase 2: Set the conventions

| Area | Convention |
|---|---|
| npm scope | `@andrewconnell`, for example `@andrewconnell/heft-stylelint-plugin` |
| Folder | `heft-plugins/<name>-plugin`, without the `heft-` prefix. Packages that are not Heft plugins go in `packages/<name>` |
| Metadata | Repository, homepage, issue and author fields point to `andrewconnell/heft-plugins` |
| Versions | Each package has its own version, starting at `0.1.0`. It reaches `1.0.0` when Andrew says so |
| Commits | Conventional Commits, squash merged, with the package as the scope |
| Shared code | None to start. A helper moves to a shared package when a second plugin needs it. The webpack hook is the likely first one |

**Releases:** release-please replaces `rush change` and hand-made tags. Each package gets its own release pull request and tag, as in Slingshot (Zonekeeper releases as one unit), and the same workflow publishes to npm with trusted publishing. This drops the "create a change file" rule from `CLAUDE.md`. Until that lands, pull requests still need a change file.

**Claude setup:** port Zonekeeper's `CLAUDE.md` shape, its rules for ADRs, commits, markdown, TypeScript and Superpowers, the ADR template, the issue templates and the labels. Labels add one `area:` per plugin group. Record the choices in this document that are costly to reverse as ADRs.

**Pull request checks (#4):** build, unit tests, test projects for changed packages, commit title, workflow linting, and a check that no published package has an install script or a telemetry dependency. Actions are pinned to a commit.

**Plugin template:** a folder an agent copies to start a plugin. Phase 2 creates the first version, and stylelint corrects it in phase 3.

**Done when** the checks run on every pull request, and a dry run of the release workflow packs the stylelint plugin under its new name.

### No options

What a plugin does when it is added with no options, in this order:

1. If a safe default exists, it uses it. Stylelint uses a bundled standard SCSS config when the project has no Stylelint config
1. If it only checks or reports, it reports and does not fail the build
1. If it cannot do anything without input, such as a vault name, it logs one line that says which option to set, and the build continues

An option that is set but wrong always fails the build.

## Phase 3: Site and stylelint, in parallel

### Stylelint

Stylelint is the baseline (**Andrew**). Phase 4 waits until it is merged.

- Configurable file globs and config file path. The defaults keep today's behavior: `src/**/*.scss` and `.stylelintrc`
- Lint errors fail the build and warnings do not. An option changes that. Today every violation is only a warning, so the README calls this out for people moving from the `@voitanos` package
- Unit tests that run Stylelint on real files
- Its own test project, README and agent runbook, in the forms below
- Corrects the template and the plugin rules wherever they do not fit
- Published as `@andrewconnell/heft-stylelint-plugin`, installable without `@next`. The `@voitanos` packages are then deprecated with a message that names the new one

### Test projects

**Andrew:** every plugin has one.

- One SPFx project per plugin in `test-projects/<name>`, made from a shared base so that an SPFx upgrade is one change
- It installs the packed plugin, as a user would, and not a link to the source
- It has a case that must pass and a case that must fail. A script checks the exit code, the messages and the files for both
- SPFx 1.24 runs on each pull request that changes the plugin. SPFx 1.22, the oldest version supported, runs with everything else on a weekly schedule, on Node.js 22 only because its generator does not support 24
- Code that calls Azure or Microsoft 365 is tested against a local fake in CI. A person runs the live check before the first release

### Agent runbooks

**Andrew:** every plugin has one, like each project site has.

- `RUNBOOK.md` in the package, shipped to npm and served at `/plugins/<name>/llms.txt`
- The parts, in order: what it does and where it ends, what to check first, what needs the person's approval, steps with a check after each, how to undo it, what to hand back
- It adds to an existing `heft.json`, or creates one that extends Microsoft's rig, because a new SPFx project has none. It is safe to run again, and ends with a working build and an open pull request. It never merges
- Install commands and the `heft.json` snippet come from the same source as the README
- Tested once per plugin by an agent that follows it on a clean SPFx project, with the result noted in the pull request

### Site

- In `site/`, built from Zonekeeper's site tooling and outside the Rush workspace, on GitHub Pages
- Home page with search and a category filter, and one page per plugin
- A plugin page shows what the plugin does, the install command, the `heft.json` snippet, options, supported versions, npm version and downloads, and an agent prompt to copy
- Pages are generated from each package's `package.json`, README, options schema and runbook. npm numbers are fetched when the site builds, on a daily schedule, and a failed fetch leaves the number out
- For agents: a root `llms.txt` that lists every plugin with when to use it, a markdown copy of each page, and a JSON catalog
- Analytics start with Ahrefs, as the other project sites do. The rest arrive with andrewconnell/andrewconnell.com#1869, together with the consent link and footer note

The site can go live with stylelint alone. A plugin appears when it is published. There are no "coming soon" pages.

## Phase 4: The other plugins

One issue, one package and one pull request each. The config dump (1) goes first, because it is the smallest plugin that proves the webpack hook. The others then run in parallel, about three at a time.

| Wave | Package | Idea | Default behavior | Case that must fail |
|---|---|---|---|---|
| A | `heft-webpack-config-dump-plugin` | 1 | Writes the final config to `temp/webpack/config/` | Output path cannot be written |
| B | `heft-bundle-analyzer-plugin` | 2 | Writes a static report in production builds and opens nothing | Invalid option |
| B | `heft-define-plugin` | 3 | Maps variables that start with `WEBPACK__` | A mapped variable is missing |
| B | `heft-webpack-plugins-plugin` | 4 | Loads the webpack plugins listed in JSON | A listed plugin is not installed |
| B | `heft-bundle-size-plugin` | 5 | Reports sizes. Fails only when a limit is set | Bundle over the limit |
| B | `heft-path-aliases-plugin` | 6 | Applies `paths` from `tsconfig.json` to webpack | Alias points to nothing |
| B | `heft-dev-server-plugin` | 7 | Changes nothing until an option is set | Port in use |
| B | `heft-env-validator-plugin` | 15 | Checks variables against a schema file and can write `.env.example` | Required variable missing |
| C | `heft-source-maps-plugin` | 8, 9 | Creates production maps. Adding them to the `.sppkg` is an option | Package has no maps when asked for |
| C | `heft-source-map-upload-plugin` | 10 | Uploads maps to private Azure Storage, then removes them from the output | Upload refused |
| C | `heft-sass-source-maps-plugin` | 11 | Restores Sass maps in development | Maps missing from the bundle |
| C | `heft-app-catalog-deploy-plugin` | 12 | Deploys only when run with an explicit flag | Not signed in |
| C | `heft-key-vault-plugin` | 13 | Loads the listed secrets into environment variables | Secret not found |
| C | `heft-app-configuration-plugin` | 14 | Loads the listed settings into environment variables | Setting not found |
| D | `heft-eslint-plugin` | 17 | Uses the project's ESLint config in place of the SPFx lint task | Lint error |
| D | `heft-spfx-doctor-plugin` | 18, 21 | Warns about bundled libraries, duplicates, version mismatches and Sass problems | Any finding in strict mode |
| D | `heft-license-checker-plugin` | 19 | Writes a report. Fails only when an allowed list is set | License not allowed |
| D | `heft-api-contract-plugin` | 20 | Compares named types with an OpenAPI file | Type does not match |
| D | `heft-csp-plugin` | 22 | Lists script origins the bundle needs | Undeclared origin |
| D | `heft-build-metrics-plugin` | 26 | Writes durations and results to a local JSON file | Output path cannot be written |
| D | `heft-version-sync-plugin` | 27 | Fails when `package.json` and `package-solution.json` disagree. Fixing them is an option | Versions differ |
| D | `jest-config-spfx` in `packages/` | 23, 24, 25 | One Jest config with SPFx mocks, and a React entry point | Failing test fails the build |
| E | `heft-plugins` setup command | 30 | Adds a plugin to `heft.json`, creating the file if it is missing | Invalid `heft.json` |
| E | Agent skill | 31 | Points an agent to the right runbook | Not applicable |
| E | `spfx-rig` | 29 | Microsoft's rig with the safe defaults wired in | A wired plugin fails the build |

I merged ideas 8 and 9, 18 and 21, and 23 to 25, because each group shares its setup and users would want them together.

**Prove first:** these plugins depend on something not yet confirmed, so their issues start with a short test. If it fails, the issue is labelled `decision` and the agent moves on.

- `heft-eslint-plugin`: that a project can turn off a task that comes from Microsoft's rig
- `heft-key-vault-plugin` and `heft-app-configuration-plugin`: that a variable set in one Heft task reaches the webpack task
- `heft-sass-source-maps-plugin`: that SPFx's Sass step can be changed from outside
- `heft-source-maps-plugin`: that files can be added to the `.sppkg` before or after it is packed
- `heft-path-aliases-plugin`: how the same aliases reach Jest

**Done when** each package meets the plugin rules, is published and is on the site, or has a `decision` label with the reason.

## Phase 5: Launch

- Article on `andrewconnell.com`, then the PnP blog copy as a pull request to `pnp/blog` with `canonicalUrl` set to the original
- Existing Heft articles updated to the new package names

Launch needs the site, stylelint and waves A and B. It does not wait for waves C to E.

## Plugin rules

The rules proposed in [plugin-ideas.md](../../plugin-ideas.md#plugin-rules) are what each pull request is reviewed against. Stylelint proves them.

Where they live and how they are enforced is tabled by Andrew. It must be settled before the stylelint work in phase 3 starts. Phases 1 and 2 do not need it.

## Unattended work

- One epic, with a sub-issue for each piece of phases 1 to 5. Phase order is recorded as blocked-by links
- Each plugin issue holds its own short design: problem, options with defaults, behavior on failure, behavior in watch and incremental builds, and the pass and fail cases. Andrew approves the issues as a batch. That approval replaces a design conversation for each plugin
- Each agent works in its own worktree. Plans stay out of `main`, as in Zonekeeper
- **Andrew:** agents merge every pull request except release pull requests. Andrew merges those, because merging one publishes to npm
- An agent merges only when every required check passes and a second agent, which did not write the code, has reviewed the pull request and its findings are fixed. Plugin pull requests are reviewed against the plugin rules
- Agents never bypass a failing check, weaken a test to make it pass, or change the repo's rulesets
- Agents work only on issues in the approved batch. An issue opened by anyone else is never built automatically
- An agent stops, comments on the issue and labels it `decision` when it needs a credential, a live tenant, an npm action, a new option that changes the design, or a third attempt at the same failure. It then takes the next unblocked issue

**Needs Andrew**

- Approve this document, then the issue batch
- Install the release-please GitHub App and its key, and set up the repo rulesets, the npm publishing environment and GitHub Pages. Zonekeeper's `docs/build-code-release.md` has the steps. Needed in phase 2
- Merge the release pull requests
- First npm publish and trusted publishing for each package, in one sitting per wave. A script publishes the finished packages of that wave, so no placeholder packages go to npm
- Deprecate the `@voitanos` packages, and turn off the Application Insights resource
- DNS for `heftplugins.andrewconnell.com`
- Live checks for ideas 10, 12, 13 and 14
- Publishing the articles

## Open

1. **Plugin rules:** location and enforcement. Tabled by Andrew

## Left to the builder

- Internal structure of each plugin, and test and script tooling within the conventions above
- Site layout and visual design, starting from Zonekeeper's
- Exact dependency versions, and the order of plugins within a wave
