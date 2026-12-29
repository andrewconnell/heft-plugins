# Releasing

Each package has its own version, release pull request and tag. `.github/workflows/release.yml` does the work. See ADR [0006](adrs/0006-release-please-per-package.md).

## Release a package

1. Merge pull requests as usual. release-please reads the commit titles on `main`, and opens or updates one release pull request for each package that changed.
1. Merge the release pull request when you want to release. This tags the package, creates the GitHub release and publishes to npm.

Only Andrew merges release pull requests.

| Commit title | Version before `1.0.0` | Version from `1.0.0` |
| --- | --- | --- |
| `fix: …` | patch | patch |
| `feat: …` | minor | minor |
| `feat!: …`, or a `BREAKING CHANGE:` footer | minor | major |
| `docs:`, `chore:`, `ci:`, `build:`, `test:`, `refactor:` | no release | no release |

A commit counts for a package when it changes a file in that package's folder. To force a version, put `Release-As: X.Y.Z` in the footer of a squash commit that changes the package.

## Publish a package for the first time

npm accepts a trusted publisher only for a package that already exists, so a person publishes the first version. The release workflow's publish job fails until this is done.

1. Merge the package's release pull request.
1. Check out the release, build it, and see what would be published:

   ```bash
   git fetch --tags && git checkout heft-stylelint-plugin-v0.1.0
   npx -y @microsoft/rush@5.183.0 install
   npx -y @microsoft/rush@5.183.0 rebuild
   node scripts/first-publish.mts
   ```

1. Publish it:

   ```bash
   npm login
   node scripts/first-publish.mts --yes
   ```

1. On npmjs.com, open the package's settings and add a trusted publisher: GitHub Actions, user `andrewconnell`, repository `heft-plugins`, workflow `release.yml`, environment `npm-publish`. Allow it to publish.
1. Under **Publishing access**, select **Require two-factor authentication and disallow tokens**.
1. Run the failed publish job again. It finds the version on npm and passes.

The first version has no provenance statement, because it does not come from GitHub Actions. Later versions do.

## Try it without publishing

Run the **Release** workflow by hand, or run `node scripts/pack.mts <folder for the packages>` after a build. Both pack every package, check the files in each, and publish nothing.

## When it fails

- **The App token step fails.** The release-please GitHub App needs **Contents** and **Pull requests** read and write on this repo. Its client ID is the variable `CI_RELEASE_PLEASE_APP_CLIENT_ID`, and its key is the secret `CI_RELEASE_PLEASE_APP_PRIVATE_KEY`.
- **The publish step reports a 404 or cannot authenticate.** The trusted publisher on npmjs.com is missing, or names another repository, workflow or environment. Fix it, then run the job again.
