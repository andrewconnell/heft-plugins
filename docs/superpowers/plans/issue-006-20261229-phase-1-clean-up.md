# Phase 1: Clean Up Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A clean clone installs, builds and tests on Node.js 22 and 24, with no telemetry code and current dependencies.

**Architecture:** Two pull requests. The first removes telemetry on the existing versions, which also repairs the install. The second updates the toolchain and the SPFx test project. The plugin's behavior does not change in either.

**Tech Stack:** Rush, pnpm, Heft, TypeScript, Jest in ESM mode, Stylelint, SPFx

**Spec:** `docs/superpowers/specs/20261228-plugin-rollout-design.md`, Phase 1

## State of `main`, checked 2026-12-29 in a throwaway clone

- `rush install` fails: `common/scripts` is out of date for the pinned Rush version
- `rush update` fails: the stylelint `postinstall` imports the telemetry package before it is built
- `rush test` fails: the SPFx project has no `test` script, and the stylelint specs cannot compile, because Stylelint is ESM only and Jest runs in CommonJS mode
- With the changes below applied, update, rebuild and test all passed on Node.js 22.24.0 and 24.24.0

## Global Constraints

- Node.js: `>=22.22.2 <23.0.0 || >=24.15.0 <25.0.0`. Stylelint 18 sets both floors
- Rush `5.183.0`, pnpm `10.34.10`, SPFx `1.24.2`. The SPFx project keeps the Heft that SPFx pins, `1.3.2`
- TypeScript stays on 5.9 for the plugin, because ts-jest needs a version below 7
- No package has an install script or a telemetry dependency
- The npm scope, folder names and version `0.1.0-beta.12` do not change here. Phase 2 changes them
- Run Rush as `npx -y @microsoft/rush@<version>`. It is not installed globally on this machine
- Every commit follows Conventional Commits, with a title of 50 characters or fewer and no gitmoji. Each pull request has a `rush change` file

## Review Focus

- A project with no `.scss` files: today Stylelint throws. Behavior stays the same here and is decided in the stylelint issue. Do not hide it
- A clean clone, not a used checkout: leftover `lib/` and `node_modules` hide the install failure. Task 1 step 7 and Task 3 step 6 use a fresh clone
- Stylelint 18 drops rules that old configs may name: Task 2's test pins one core rule, and the README example is corrected in Task 2
- Node.js warnings on stderr make Rush report failure: Task 1's test command turns off the experimental warning
- An `@voitanos` user upgrading from beta.11: `files` no longer ships `scripts/`. Task 1 step 6 checks the packed contents

---

### Task 1: Remove telemetry

**Files:**
- Delete: `packages/telemetry-core/` (includes `PRIVACY.md`), `heft-plugins/heft-stylelint-plugin/scripts/`
- Modify: `rush.json`, `common/config/rush/version-policies.json`, `common/config/rush/command-line.json`, `common/scripts/*`, `common/config/rush/pnpm-lock.yaml`, `.vscode/settings.json`, `.github/workflows/plugin-publish.yml`
- Modify: `heft-plugins/heft-stylelint-plugin/{package.json,CLAUDE.md,config/jest.config.json,src/StylelintPlugin.ts}`, `test-projects/spfx-react-webpart/CLAUDE.md`
- Test: `heft-plugins/heft-stylelint-plugin/src/StylelintPlugin.spec.ts` (replaced)

**Interfaces:**
- Produces: `StylelintPlugin` (default export), `PLUGIN_NAME` and `IStylelintPluginOptions`, all unchanged. The `test` script that later packages copy: `node --experimental-vm-modules --disable-warning=ExperimentalWarning node_modules/@rushstack/heft/bin/heft test --clean`

- [ ] **Step 1: Replace the spec with a test that lints a real file**

The current spec only checks mocks. Write a temporary folder holding `src/a.scss` with `a { color: #ggg; }` and `.stylelintrc` with `{"rules":{"color-no-invalid-hex":true}}`. Apply the plugin with a fake session whose `tapPromise` captures the run function, then await it.

```ts
it('prints a violation as a warning', async () => {
  expect(warnings).toHaveLength(1);
  expect(warnings[0]).toMatch(/^src\/a\.scss:1:\d+ - \(color-no-invalid-hex\)/);
});

it('prints no warning for a clean file', async () => {
  // a.scss is `a { color: #fff; }`
  expect(warnings).toHaveLength(0);
});
```

Use plain functions for the fakes. The `jest` global does not exist in ESM mode.

- [ ] **Step 2: Confirm the install fails today**

Run: `npx -y @microsoft/rush@5.162.0 update`
Expected: FAIL with `ERR_MODULE_NOT_FOUND` for `heft-plugins-telemetry-core/lib/index.js`

- [ ] **Step 3: Remove the package and its references**

Delete the folders above. Remove the telemetry project from `rush.json`, its policy from `version-policies.json`, its scope from `.vscode/settings.json`, and its mapping from `jest.config.json`. In the plugin's `package.json` remove the `postinstall` script, the telemetry dependency and the `scripts/` entry in `files`, and set the `test` script from Interfaces. In `StylelintPlugin.ts` remove `PACKAGE_NAME`, `getPackageVersion`, `_telemetry`, the timing and count variables, and the `try/catch/finally`, so that errors from Stylelint propagate as before. Remove telemetry from both `CLAUDE.md` files.

- [ ] **Step 4: Clean the publish workflow**

Remove the `telemetry-core@v*.*.*` tag, the `telemetry-core` case, the connection string comment, and the inject and verify steps.

- [ ] **Step 5: Install, build and test**

In `command-line.json` set `ignoreMissingScript` to `true` for `test`.

Run: `npx -y @microsoft/rush@5.162.0 update`, then `rebuild`, then `test`, on Node.js 22
Expected: all exit 0, and 2 stylelint tests pass

- [ ] **Step 6: Check for leftovers**

Run: `git grep -niE 'telemetry|insights|postinstall' -- ':!docs' ':!*lock*'`
Expected: no output

Run: `npm pack --dry-run` in the plugin folder
Expected: only `lib/`, `heft-plugin.json`, `package.json` and `README.md`

- [ ] **Step 7: Commit, then prove it on a fresh clone**

Create the change file with `rush change`, type `patch`, message "Remove telemetry and the install script".

```bash
git commit -m "feat!: remove telemetry from the plugins"
```

Clone the branch into a new folder and repeat step 5. Expected: all exit 0.

---

### Task 2: Update the toolchain and the stylelint plugin

**Files:**
- Modify: `rush.json`, `common/scripts/*`, `common/config/rush/{common-versions.json,pnpm-lock.yaml}`, `common/autoinstallers/rush-commitlint/{package.json,pnpm-lock.yaml}`, `.github/workflows/plugin-publish.yml`, `.claude/CLAUDE.md`
- Modify: `heft-plugins/heft-stylelint-plugin/{package.json,README.md}`
- Test: `heft-plugins/heft-stylelint-plugin/src/StylelintPlugin.spec.ts`

**Interfaces:**
- Consumes: the `test` script and spec from Task 1
- Produces: the versions below, which every later package copies

| Package | Version |
|---|---|
| `stylelint` | `18.3.0` |
| `stylelint-config-standard` | `41.1.0` |
| `stylelint-config-standard-scss` | `18.0.0` |
| `stylelint-scss` | `7.6.1` |
| `@rushstack/heft` (dev) | `1.4.3` |
| `@rushstack/heft-jest-plugin` | `2.0.26` |
| `@rushstack/heft-typescript-plugin` | `1.3.31` |
| `jest`, `jest-environment-node` | `~30.3.0` |
| `@types/jest` | `30.0.0` |
| `ts-jest` | `29.4.16` |
| `@types/node` | `22.20.8` |
| `typescript` | `5.9.3` |
| `@commitlint/cli`, `@commitlint/config-conventional` | `~21.3.0` |

- [ ] **Step 1: Set the Rush, pnpm and Node.js versions from Global Constraints in `rush.json`**

Set the same Rush version in the workflow. Remove `packageManager` from the plugin's `package.json`, because it names a different pnpm from the one Rush uses. Keep the Heft peer range `>=1.0.0 <2.0.0`.

- [ ] **Step 2: Set the versions in the table, then update**

Run: `npx -y @microsoft/rush@5.183.0 update --full`, then `update-autoinstaller --name rush-commitlint`
Expected: both exit 0

- [ ] **Step 3: Run the Task 1 tests on Stylelint 18**

Run: `npx -y @microsoft/rush@5.183.0 test --only @voitanos/heft-stylelint-plugin` on Node.js 22 and 24
Expected: 2 tests pass on both

- [ ] **Step 4: Correct the README config example**

It names `value-list-comma-space-after`, a formatting rule that Stylelint removed. Replace the `rules` block with `"rules": {}` and `extends` with `stylelint-config-standard-scss`, and drop `plugins`. Add a test that loads that exact config and expects no `Unknown rule` text in the output.

- [ ] **Step 5: Update the versions in `.claude/CLAUDE.md`, add a change file and commit**

```bash
git commit -m "build: update rush, heft and stylelint"
```

---

### Task 3: Move the test project to SPFx 1.24.2

**Files:**
- Modify: `test-projects/spfx-react-webpart/{package.json,tsconfig.json,.yo-rc.json,CLAUDE.md}`, `src/webparts/helloWorld/components/HelloWorld.tsx`
- Create: `test-projects/spfx-react-webpart/eslint.config.js`
- Delete: `test-projects/spfx-react-webpart/{.eslintrc.js,package-lock.json}`

**Interfaces:**
- Consumes: Rush `5.183.0` from Task 2
- Produces: an SPFx 1.24.2 React web part project that builds, used as the base for the phase 3 test projects

- [ ] **Step 1: Generate a reference project in a temporary folder**

Use `@microsoft/generator-sharepoint@1.24.2` with a React web part named HelloWorld. Copy its `package.json` dependencies, `engines`, `eslint.config.js` and `tsconfig.json`. This brings React 18.3.1 and ESLint 9.37.0. Remove `overrides` and `resolutions`, which pnpm ignores in a workspace project.

- [ ] **Step 2: Build and see the one source error**

Run: `npx -y @microsoft/rush@5.183.0 update`, then `rebuild --only spfx-react-webpart`
Expected: FAIL with `@typescript-eslint/no-require-imports` at `HelloWorld.tsx:19`

- [ ] **Step 3: Import the images as the 1.24 template does**

`import welcomeDark from '../assets/welcome-dark.png';` and `welcomeLight` from `welcome-light.png`, used in place of the two `require()` calls.

- [ ] **Step 4: Build again**

Run: `npx -y @microsoft/rush@5.183.0 rebuild`
Expected: exit 0, and `sharepoint/solution/test-spfx-project.sppkg` exists

- [ ] **Step 5: Set `version` to `1.24.2` in `.yo-rc.json` and commit**

```bash
git commit -m "build: move the test project to spfx 1.24.2"
```

- [ ] **Step 6: Prove the phase on fresh clones**

In two new clones, one on Node.js 22 and one on 24, run `install`, `rebuild` and `test`. Expected: all exit 0. `install` is used here, not `update`, because it proves the committed lockfile and scripts are current.

## Pull requests

1. Task 1, for the "Remove telemetry" issue
1. Tasks 2 and 3, for the "Update dependencies" issue
