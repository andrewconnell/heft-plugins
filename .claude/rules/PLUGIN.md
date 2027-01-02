# Plugin Rules

Every plugin in this repo meets these rules. They apply when you create a plugin and when you change one. See ADR [0001](../../docs/adrs/0001-plugin-rules-in-one-file.md).

`scripts/plugin-rules.mts` checks the rules marked **(checked)** on every pull request. Run it with `node scripts/plugin-rules.mts`. Review covers the rest. A rule that does not fit is changed here, in the pull request that needs it, with the reason. It is never quietly skipped.

Packages that are not Heft plugins, in `packages/`, meet every rule except those about `heft-plugin.json`, the options schema, `heft.json` and Heft as a peer dependency. Such a package is `@andrewconnell/<name>`, in `packages/<name>`, and has a test project and a page on the site like a plugin. Its `category` is `presets-and-tools`, which no plugin has **(checked)**. The root `README.md` and the site list that group as "Presets and tools", apart from the categories of the plugins. See ADR [0031](../../docs/adrs/0031-packages-that-are-not-plugins-share-one-category.md).

## Before code

- The issue states the problem, the options with their defaults, what happens on failure, and the case that must pass and the case that must fail
- The issue says whether the plugin needs live Azure or Microsoft 365 resources

## Package

- The folder is a project in `rush.json`, and has an entry in `release-please-config.json` and in `.release-please-manifest.json`, where a new package starts at `0.0.0` **(checked)**
- The package is `@andrewconnell/heft-<name>-plugin`, in `heft-plugins/<name>-plugin` **(checked)**
- `package.json` has the same fields, in the same order, as the stylelint plugin's. Repository **(checked)** and issue links point to this repo. `homepage` is the plugin's page on the site **(checked)**
- npm gets `lib/`, `heft-plugin.json`, `package.json`, `README.md`, `RUNBOOK.md` and `LICENSE`, and nothing else. Compiled tests stay out **(checked)**. A rig in `packages/` also gets `profiles/`, with JSON files only, because Heft reads a rig's config files from that folder of the package **(checked)**
- `LICENSE` is MIT, and names Andrew Connell as the copyright holder **(checked: the holder)**
- No telemetry, and no install scripts (`preinstall`, `install`, `postinstall`, `prepare`) **(checked)**. The check knows common telemetry packages by name, so review still looks for others
- No network calls, unless that is the plugin's purpose and its README says so
- `@rushstack/heft` is a peer dependency. **(checked)** SPFx supplies Heft and webpack, so a plugin never brings its own
- Every other dependency has a reason in the pull request

## Options

- Every option is in the JSON schema with a description **(checked)**, and a default when it has one
- The schema sets `additionalProperties` to `false`, so a misspelled option fails the build **(checked)**
- An option that is set but wrong fails the build, and the message names the option
- With no options, a plugin never breaks a standard SPFx project. It does the first of these that fits:
  1. Uses a safe default
  1. Reports, without failing the build
  1. Logs one line that names the option to set, and lets the build continue

## Behavior

- Errors name the file or setting, and say how to fix it
- Development builds, production builds, watch mode and incremental builds each have a defined behavior. In watch mode a plugin runs again only when its inputs change
- A plugin that reads or changes the webpack config uses the hooks of Microsoft's webpack task. See ADR [0008](../../docs/adrs/0008-webpack-plugins-use-the-heft-accessor-hooks.md)
- Secrets are never logged, and never written to the build output. A message may show a variable's name, not its value

## Proof

- The package has a `test` script, because Rush skips a package without one **(checked)**
- Unit tests cover what the plugin does with real files, not only that it registers a hook
- An SPFx project in `test-projects/<name>-plugin` installs the packed plugin, and its `cases.json` has one build that must pass and one that must fail **(checked)**. See [`test-projects/README.md`](../../test-projects/README.md)
- Tests pass on every supported Node.js version, and on the oldest and newest supported SPFx versions
- Code that calls Azure or Microsoft 365 is tested against a local fake. Andrew runs the live check before the first release

## Docs

- `README.md`, in this order: what it does, install, `heft.json` snippet, options, examples, troubleshooting, FAQ
- The `## FAQ` section has three to five questions that people ask about the plugin. Each `### ` heading is a question that ends with `?`, and its answer is one or two paragraphs that say only what the rest of the README says. The site writes the section into the page's structured data, and its build fails on any other form. See [`docs/site.md`](../../docs/site.md#structured-data)
- Above its first section, `README.md` has the line that links to the plugin's page, its runbook and the catalog **(checked)**. The site leaves this line out of the page
- Links in `README.md` are full addresses, so that they work on npm
- The options table matches the JSON schema
- The first JSON block under "Configure" in a plugin's `README.md` is its whole `config/heft.json` for a new project. The setup command adds it, without `options`, so `packages/heft-plugins/src/catalog.json` has a copy **(checked by `scripts/setup-catalog.mts`)**. See ADR [0030](../../docs/adrs/0030-the-setup-command-takes-each-plugins-config-from-its-readme.md)
- Before its first release, the plugin gets a row in the root `README.md`, under its category, with links to its page, its npm package and its runbook **(checked by `scripts/root-readme.mts`, once it is released)**. A package that is not a Heft plugin gets its row under "Presets and tools", the section after the plugins
- `RUNBOOK.md` for agents, in this order: what it does and where it ends, what to check first, what needs the person's approval, steps with a check after each, how to undo it, what to hand back. It adds to an existing `heft.json` and never replaces it, is safe to run again, and never merges
- An agent has followed the runbook on a clean SPFx project, and the pull request says how that went
- Metadata for the site: `category` in `package.json`, one of the categories in `scripts/plugin-rules.mts` **(checked)**. A plugin names any of them except `presets-and-tools`, and a package that is not a Heft plugin names only that one **(checked)**. The site takes the summary from `description`, and the supported versions from the README
