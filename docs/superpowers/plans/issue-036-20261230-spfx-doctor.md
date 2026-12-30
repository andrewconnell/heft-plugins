# SPFx doctor plan

Issue #36. Package `@andrewconnell/heft-spfx-doctor-plugin`.

## Findings

| ID | Source | Rule |
| --- | --- | --- |
| `spfx-version-mismatch` | installed packages | The SPFx packages in `package.json` do not all have the same installed version |
| `unsupported-package-version` | installed packages | A package does not fit what the installed SPFx packages ask for (`peerDependencies`, and the React that they depend on) |
| `unsupported-node-version` | installed packages | Node.js does not fit `engines` of the installed SPFx packages |
| `sass-import` | `src/**/*.scss` | `@import`, when the Sass in the rig deprecates it and SPFx hides the warning |
| `sass-not-module` | webpack | Code reads class names from a stylesheet that is not a `.module.scss` file |
| `bundled-external` | webpack | A copy of a library that SharePoint loads separately is in the bundle |
| `duplicate-package` | webpack | Two copies of a package in one bundle |
| `whole-lodash` | webpack | The project's own code pulls in all of lodash |

## Steps

1. `findings.ts`: the IDs, the interface and the options
1. `packages.ts` and `sass.ts`, with tests on real files
1. `BundlePlugin.ts`: a webpack plugin on `done`, with tests that run Microsoft's webpack task
1. `SpfxDoctorPlugin.ts`: `run`, `runIncremental`, `strict`, `ignore`
1. Test project: an untouched project, one with each finding, strict, ignore, bad options. SPFx 1.24 and 1.22
1. Try other generator templates and common libraries, to look for false findings
1. README, RUNBOOK, CLAUDE.md, ADR check
