# Site Release Wait Implementation Plan

**Goal:** After a release, the site builds only when npm shows the released version as `latest`.

**Architecture:** A job in `release.yml` between `publish` and `site` runs `scripts/wait-for-npm.mts`. It is a job of its own, before the site's queue, so a deployment that replaces a queued one also finds the new version.

**Spec:** Issue #19, "What remains".

## Review Focus

- npm answers with an error or not at all: try again, do not fail
- `latest` is still the release candidate of the same version: keep waiting
- npm already has a newer version than this release: stop waiting
- One of several packages stays missing: name it, and only it

### Task 1: Wait for npm

**Files:** create `scripts/wait-for-npm.mts` and `scripts/wait-for-npm.test.mts`; modify `.github/workflows/release.yml`, `docs/site.md`, `docs/releasing.md`

**Interfaces:** `waitForNpm(releases: Pick<Release, 'name' | 'version'>[], latest: (name: string) => Promise<string>, timeout: number, interval: number): Promise<string[]>` returns one line for each package that npm does not show in time. It uses `waitUntil` from `first-publish.mts`.

- [ ] Write the tests for the cases above, and see them fail
- [ ] Implement, and run `node --test scripts/*.test.mts`
- [ ] Add the job `shown` with a limit of 15 minutes, and make `site` need it. A timeout fails the job, so that "Re-run failed jobs" updates the site
- [ ] Run it against npm with a real version and with one that does not exist
- [ ] Update the docs, run actionlint and zizmor, and delete this plan
