---
number: "0029"
title: The rig extends Microsoft's, and depends on released plugins
status: Accepted
approval_date: 2027-01-02
---

# The rig extends Microsoft's, and depends on released plugins

## Context

The rig (#45) gives an SPFx project Stylelint, the SPFx doctor, version sync and build metrics by changing one line in `config/rig.json`. This was read from the code of Heft 1.1.2 (SPFx 1.22.2) and 1.3.2 (SPFx 1.24.2), and tried in real builds of both.

- `rig.json` names one rig, and rigs do not chain. Heft looks for a config file in the project, then in `profiles/default/config/` of that one rig
- A config file in a rig can extend a file of another package. Heft finds that package from the folder of the file
- Heft finds a plugin from the folder of the `heft.json` that names it. A plugin that the rig's file names is looked for from the rig
- Heft takes TypeScript and ESLint from the project's `devDependencies` first, then from the `dependencies` of the rig, then from the top of `node_modules`
- Microsoft's rig has 6 config files in SPFx 1.22 and 7 in 1.24, which added `static-asset-typings.json`
- A new SPFx project names Microsoft's rig in `tsconfig.json`, `config/sass.json` and `config/typescript.json`, so it keeps that package
- Rush does not install a project that depends on another project of the repo with a plain range. It asks for a `workspace:` reference, or for the dependency in `decoupledLocalDependencies`
- The repo packs with `npm pack`, which publishes a `workspace:` reference as it is

### Options considered

**Option 1: files that extend Microsoft's, the plugins as dependencies from npm, Microsoft's rig and Heft as peer dependencies (chosen)**

- Pros: nothing of SPFx is copied, so an SPFx update changes the build without a release of the rig. One copy of Heft and of Microsoft's rig. `package.json` is published as it is in the repo
- Cons: a config file that a later SPFx adds to its rig is lost until the rig has one too. In this repo the rig gets the plugins from npm, so a change to a plugin is not tested with the rig until it is released

**Option 2: a copy of Microsoft's `heft.json` and config files**

- Pros: needs no second rig in the project. `heft eject-webpack` would work
- Cons: one copy for each SPFx version, and every SPFx update can break it. ADR [0014](0014-replace-the-plugin-of-a-rig-task.md) rejected this for the same reason

**Option 3: the plugins as `workspace:` dependencies, and a step that rewrites them before `npm pack`**

- Pros: the rig is built and tested with the plugins of the repo
- Cons: a new step in the release, which must not go wrong. The test project would check plugins that a user cannot install yet

**Option 4: Microsoft's rig as a dependency of the rig**

- Pros: the project needs only one rig in `package.json`
- Cons: the version of SPFx would be decided by the rig and not by the project. A new project's files name Microsoft's rig, so it must be at the top of `node_modules` anyway

## Decision

Option 1.

- **The profile has one file for each config file of Microsoft's rig.** `heft.json` extends Microsoft's and adds the four plugins. Every other file only extends the file with the same name. A unit test lists the files
- **No entry has options.** The defaults are those of the plugins, and are decided in one place
- **Version sync is in the phase `check-version`,** which `build` and `package-solution` depend on, as ADR [0010](0010-checks-before-the-build-get-their-own-phase.md) says. Build metrics is in `heftPlugins`, as ADR [0017](0017-plugins-that-see-the-whole-build-are-lifecycle-plugins.md) says
- **The four plugins are `dependencies`,** with ranges that accept patch releases: `^0.1.0` means that before `1.0.0`
- **`@microsoft/spfx-web-build-rig` and `@rushstack/heft` are `peerDependencies`**
- **`rush.json` lists the four plugins in `decoupledLocalDependencies`** of the rig
- **npm gets `profiles/`,** which the plugin rules now allow for a package in `packages/`. The package has no `lib/`
- **The test project installs only the packed rig.** npm gets the plugins from the registry, as for a user

## Consequences

**Positive**

- A new SPFx project builds on SPFx 1.22.2 and 1.24.2 after a change to `config/rig.json` only
- A project sets an option, or turns a plugin off, in a `config/heft.json` that extends the rig's file. The option merges into the rig's entry, so the plugin is still found from the rig
- To undo it, change `rig.json` back

**Trade-offs**

- `heft eject-webpack` reads the rig's `heft.json` as text and expects Microsoft's. With this rig it writes a `config/heft.json` that still has the tasks it must remove. The README says to change `rig.json` back first
- A project that removed `typescript` or `eslint` from its `devDependencies` got them from Microsoft's rig, and with this rig gets what is at the top of `node_modules`. A new project lists both
- A project with its own `config/heft.json` must also change `extends` in it. Changing `rig.json` alone is enough only without that file
- After a plugin releases a minor version, someone raises its range in the rig. Until then the rig installs the older one
- The test project of the rig needs the registry, and a release of a plugin can change its result without a change to the rig

**Follow-up**

- When a new SPFx version comes out, compare the files of Microsoft's rig with the profile, and the names of its phases and tasks with `check-version`, `stylelint` and `spfx-doctor`
- If plugin releases often leave the rig behind, let release-please raise the ranges

## References

- Issue: #45
- Design: [`issue-006-20261228-plugin-rollout-design.md`](../superpowers/specs/issue-006-20261228-plugin-rollout-design.md)
- ADRs [0010](0010-checks-before-the-build-get-their-own-phase.md), [0014](0014-replace-the-plugin-of-a-rig-task.md) and [0017](0017-plugins-that-see-the-whole-build-are-lifecycle-plugins.md)
