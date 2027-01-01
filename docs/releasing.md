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
| `perf: …`, `revert: …` | patch | patch |
| `feat!: …`, or a `BREAKING CHANGE:` footer | minor | major |
| `docs:`, `chore:`, `ci:`, `build:`, `test:`, `refactor:` | no release | no release |

A commit counts for a package when it changes a file in that package's folder. To force a version, put `Release-As: X.Y.Z` in the footer of a squash commit that changes the package.

## Release a new package

npm needs a person once for each new package. Do several at a time.

1. Add each new package to the tables in the root [`README.md`](../README.md), in a pull request to `main`. Until then, a check on the package's release pull request fails.
1. Merge the release pull requests of the new packages. Each publish job fails, and says that the package is not on npm yet.
1. In an up-to-date `main`, on Node.js 22 or 24, see what will happen:

   ```bash
   node scripts/first-publish.mts
   ```

1. Do it. You need npm 11.15.0 or later, and two-factor authentication on your npm account:

   ```bash
   npm login
   node scripts/first-publish.mts --yes
   ```

   For each new package, this publishes a release candidate such as `0.1.0-rc.0` from the file that the workflow built. It then tells npm to trust `release.yml`, and waits until npm shows the package, which can take some minutes.

1. When the script says so, and within 2 days, open the workflow run of each release you merged, and select **Re-run failed jobs**. It publishes the real version. npm drops a trusted publisher that has not published within 2 days.
1. On npmjs.com, under each package's **Publishing access**, select **Require two-factor authentication and disallow tokens**. The `next` tag stays on the release candidate. To remove it, run `npm dist-tag rm <package> next`.

## Try it without publishing

Run the **Release** workflow by hand and leave the tag empty, or run `node scripts/pack.mts <output folder>` after a build. Both pack every package, check the files in each, and publish nothing.

## When it fails

- **The publish job says that a package is not on npm yet, after `first-publish.mts --yes` worked.** npm is still processing it. Wait until `npm view <package> version` answers, and select **Re-run failed jobs** again.
- **`first-publish.mts --yes` lists a problem with one package.** The other packages are done. Fix the problem, wait until `npm view` answers for the packages that it did publish, and run the script again if a package is not published. It skips every package that npm shows. Then select **Re-run failed jobs**, within 2 days.
- **Use "Re-run failed jobs", not "Re-run all jobs".** On a full run, release-please finds the tags already there and reports nothing to publish. The run is green and npm has nothing.
- **A pack job fails.** There is no packed file, so its publish job fails too, and `first-publish.mts` has nothing to publish. If the cause was temporary, select **Re-run failed jobs**. That runs the same workflow file again, so after a fix to `release.yml` on `main`, run the **Release** workflow by hand from `main` instead, with the tag. For a new package, the publish job of that run fails until you run `first-publish.mts --yes`. Then select **Re-run failed jobs** on that run, not on the first one. Both ways build the code at the tag. If that code is the cause, fix it in a pull request and release a new version.
- **A release is tagged but not on npm, and there is no failed publish job to run again.** This includes a failed **Tag merged releases** job: running that one again finds the tag and publishes nothing. Run the **Release** workflow by hand from `main`, with the tag, such as `heft-stylelint-plugin-v0.1.0`. It does nothing if npm already has that version, and fails if npm has a newer one.
- **"Wait until npm shows the release" fails.** The package is published, but npm did not show it within 15 minutes. When `npm view <package> version` answers with the new version, select **Re-run failed jobs**, which also updates the site.
- **The site job fails, or is cancelled.** This does not affect npm, and the site updates itself within a day. To update it now, run the **Deploy site** workflow by hand.
- **The App token step fails.** The release-please GitHub App needs **Contents** and **Pull requests** read and write on this repo. Its client ID is the variable `CI_RELEASE_PLEASE_APP_CLIENT_ID`, and its key is the secret `CI_RELEASE_PLEASE_APP_PRIVATE_KEY`.
- **The publish step reports a 404 or cannot authenticate.** The trusted publisher is missing or expired, does not allow publishing, or names another repository, workflow or environment. `npm trust list <package>` shows it. It cannot be edited: remove it with `npm trust revoke <package> --id <id>`, add it again, and run the job again within 2 days:

  ```bash
  npm trust github <package> --repo andrewconnell/heft-plugins --file release.yml --env npm-publish --allow-publish
  ```
