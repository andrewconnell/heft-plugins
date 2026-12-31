# Test projects

Each plugin, and each package in `packages/`, is tested in a real SPFx project that installs it packed with npm, as a user would.

```text
_base/spfx-<version>/     an SPFx project from Microsoft's generator, with a lockfile
<package folder name>/
  cases.json              the builds to run, and what each one must do
  project/                files that every case copies over the base project
  <other folders>/        files that one case adds
```

Build the plugins first, then run a test project from the repo root:

```bash
npx -y @microsoft/rush@5.183.0 rebuild
node scripts/test-project.mts stylelint-plugin
node scripts/test-project.mts stylelint-plugin --spfx 1.22    # needs Node.js 22
```

The projects are built in `temp/test-projects/`, and stay there so that you can look at them.

## Write cases.json

A test project needs at least one case that passes and one that fails. Every case starts from a clean project.

| Field | Required | What it does |
| --- | --- | --- |
| `name` | yes | Says what the case proves |
| `command` | yes | Arguments for `heft`, such as `["build", "--clean", "--production"]` |
| `files` | no | A folder in this test project to copy over the SPFx project |
| `env` | no | Environment variables to set |
| `expect.build` | yes | `passes` or `fails` |
| `expect.output` | see below | Regular expressions that the output must match |
| `expect.noOutput` | no | Regular expressions that the output must not match |
| `expect.files`, `expect.noFiles` | no | Files that must, or must not, exist after the build |
| `expect.contents`, `expect.noContents` | no | For each file, regular expressions that its text must, or must not, match: `{ "temp/a.json": ["\"mode\""] }` |

A test project that needs more packages than the tested one lists them in `install`, next to `cases`, for each SPFx version: `{ "1.22": ["@testing-library/react@12.1.5"], "1.24": ["@testing-library/react@16.3.3"] }`. Use exact versions, and list every SPFx version in `_base`.

Each case must prove that the plugin did its job:

- **A case that fails** names the plugin's message in `expect.output`. Otherwise a mistake in the project would count
- **A case that passes** names a message in `expect.output`, a file in `expect.files`, or text in `expect.contents`. Otherwise a plugin that Heft never loaded would pass

A case can replace `package.json` in its own folder, but nothing is installed from it. `project/` cannot hold one.

## Update SPFx

Create a project with the new generator (web part, React, npm), and put it in `_base/spfx-<version>` with its `package-lock.json`. Then change `NEWEST` in `scripts/test-project.mts` and the versions in `.github/workflows/test-projects.yml`.
