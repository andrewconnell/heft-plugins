# Plugin Rules

Every plugin in this repo meets these rules. They apply when you create a plugin and when you change one. See ADR [0001](../../docs/adrs/0001-plugin-rules-in-one-file.md).

Pull requests are reviewed against this file. A rule that does not fit is changed here, in the pull request that needs it, with the reason. It is never quietly skipped.

Packages that are not Heft plugins, in `packages/`, meet the rules that apply to them.

## Before code

- The issue states the problem, the options with their defaults, what happens on failure, and the case that must pass and the case that must fail
- The issue says whether the plugin needs live Azure or Microsoft 365 resources

## Package

- The package is `@andrewconnell/heft-<name>-plugin`, in `heft-plugins/<name>-plugin`
- `package.json` has the same fields, in the same order, as the stylelint plugin's. Repository, homepage and issue links point to this repo
- npm gets `lib/`, `heft-plugin.json`, `package.json`, `README.md`, `RUNBOOK.md` and `LICENSE`, and nothing else
- No telemetry, and no install scripts (`preinstall`, `install`, `postinstall`, `prepare`)
- No network calls, unless that is the plugin's purpose and its README says so
- `@rushstack/heft` is a peer dependency. SPFx supplies Heft and webpack, so a plugin never brings its own
- Every other dependency has a reason in the pull request

## Options

- Every option is in the JSON schema with a description, and a default when it has one
- An option that is set but wrong fails the build, and the message names the option
- With no options, a plugin never breaks a standard SPFx project. It does the first of these that fits:
  1. Uses a safe default
  1. Reports, without failing the build
  1. Logs one line that names the option to set, and lets the build continue

## Behavior

- Errors name the file or setting, and say how to fix it
- Development builds, production builds, watch mode and incremental builds each have a defined behavior. In watch mode a plugin runs again only when its inputs change
- Secrets are never logged, and never written to the build output. A message may show a variable's name, not its value

## Proof

- Unit tests cover what the plugin does with real files, not only that it registers a hook
- An SPFx project in `test-projects/<name>` installs the packed plugin, and a script checks one build that must pass and one that must fail
- Tests pass on every supported Node.js version, and on the oldest and newest supported SPFx versions
- Code that calls Azure or Microsoft 365 is tested against a local fake. Andrew runs the live check before the first release

## Docs

- `README.md`, in this order: what it does, install, `heft.json` snippet, options, examples, troubleshooting
- The options table matches the JSON schema
- `RUNBOOK.md` for agents, in this order: what it does and where it ends, what to check first, what needs the person's approval, steps with a check after each, how to undo it, what to hand back. It adds to an existing `heft.json` and never replaces it, is safe to run again, and never merges
- An agent has followed the runbook on a clean SPFx project, and the pull request says how that went
- Metadata for the site: category, summary and supported versions
