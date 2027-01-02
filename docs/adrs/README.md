# ADR index

Architecture decisions for this repo. Use the [template](0000-adr-template.md) for new records. Name files `####-description.md`, all lowercase, dashes between words. The next number is the highest existing plus one.

| ADR | Title | Status |
| --- | --- | --- |
| [0001](0001-plugin-rules-in-one-file.md) | Plugin rules live in one rules file, enforced by checks and review | Accepted |
| [0002](0002-no-telemetry-or-install-scripts.md) | Plugins have no telemetry and no install scripts | Accepted |
| [0003](0003-superpowers-plans-never-reach-main.md) | Superpowers plans never reach `main` | Accepted |
| [0004](0004-one-package-and-version-per-plugin.md) | One npm package and one version per plugin | Accepted |
| [0005](0005-agents-merge-everything-except-releases.md) | Agents merge every pull request except releases | Accepted |
| [0006](0006-release-please-per-package.md) | release-please releases each package from commit titles | Accepted |
| [0007](0007-site-generated-from-package-files.md) | The site is generated from the package files | Accepted |
| [0008](0008-webpack-plugins-use-the-heft-accessor-hooks.md) | Webpack plugins use the accessor hooks of Microsoft's webpack task | Accepted |
| [0009](0009-the-site-uses-the-shared-consent-script.md) | The site uses andrewconnell.com's shared consent script | Accepted |
| [0010](0010-checks-before-the-build-get-their-own-phase.md) | Checks that must come before the build get their own phase | Accepted |
| [0011](0011-source-maps-go-into-the-package-after-spfx-packs-it.md) | Source maps go into the package after SPFx packs it | Accepted |
| [0012](0012-errors-after-a-webpack-build-go-on-the-compilation.md) | Errors after a webpack build go on the compilation | Accepted |
| [0013](0013-deploys-sign-in-with-the-cli-for-microsoft-365.md) | App catalog deploys sign in with the CLI for Microsoft 365 | Accepted |
| [0014](0014-replace-the-plugin-of-a-rig-task.md) | Replace the plugin of a rig task, and keep the task | Accepted |
| [0017](0017-plugins-that-see-the-whole-build-are-lifecycle-plugins.md) | Plugins that see the whole build are lifecycle plugins | Accepted |
| [0018](0018-jest-mocks-only-what-microsoft-does-not-publish.md) | The Jest config mocks only what Microsoft does not publish | Accepted |
| [0019](0019-path-aliases-are-resolved-in-webpack-and-jest.md) | Path aliases are resolved in webpack and Jest | Proposed |
| [0020](0020-the-dev-server-port-changes-in-the-webpack-config.md) | The dev server port changes in the webpack config, and a port in use ends Heft | Accepted |
| [0021](0021-plugins-that-load-from-azure-sign-in-with-azure-identity.md) | Plugins that load values from Azure sign in with Azure Identity | Accepted |
| [0022](0022-the-site-colors-code-with-chroma.md) | The site colors code with Chroma's own release | Accepted |
| [0024](0024-api-contracts-compare-in-one-direction.md) | API contracts compare in one direction | Proposed |
| [0025](0025-source-maps-leave-the-output-in-the-build-phase.md) | Source maps leave the output in the build phase, and uploads never replace one | Accepted |
| [0026](0026-plugins-share-code-as-checked-copies.md) | Plugins share code as copies that a check keeps the same | Accepted |
| [0027](0027-response-headers-come-from-a-shared-worker.md) | The site's response headers come from a shared Worker | Accepted |
| [0028](0028-the-agent-skill-is-a-folder-that-reads-the-site.md) | The agent skill is a folder in this repo that reads the site | Accepted |
| [0029](0029-the-rig-extends-microsofts-and-depends-on-released-plugins.md) | The rig extends Microsoft's, and depends on released plugins | Accepted |
| [0030](0030-the-setup-command-takes-each-plugins-config-from-its-readme.md) | The setup command takes each plugin's config from its README | Accepted |
| [0031](0031-packages-that-are-not-plugins-share-one-category.md) | Packages that are not plugins share one category | Accepted |

- Design: [`issue-006-20261228-plugin-rollout-design.md`](../superpowers/specs/issue-006-20261228-plugin-rollout-design.md)
- ADR rules: [`.claude/rules/ADR.md`](../../.claude/rules/ADR.md)
