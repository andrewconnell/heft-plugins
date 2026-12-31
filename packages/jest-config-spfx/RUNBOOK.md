# Runbook: add @andrewconnell/jest-config-spfx to an SPFx project

For AI agents. Follow the steps in order.

## What this does

It makes tests that import SPFx code run in the Jest that the project already has, and adds a first test of a web part.

It ends with a working build and an open pull request. It does not merge, deploy, or change the code of the web parts.

## Check first

1. `package.json` lists `@microsoft/spfx-web-build-rig`. If it does not, stop: the project does not build with Heft, and this package does not work with gulp.
1. `node --version` fits `engines` in `package.json`, and is 22.22.2 or later, or 24.15.0 or later.
1. `npx heft test --clean` passes before you change anything. If it fails only with `Cannot find module '@msinternal/…'`, go on: this package fixes that. If it fails with something else, stop and report the error.
1. `config/jest.config.json`: note whether it exists, and what is in it. If it already extends this package, go to step 4 of Steps.
1. `package.json`: note the version of `react`, if it is there, and whether `jest`, `ts-jest` or `jest-environment-jsdom` is listed.

## Ask the person first

- If the project has React: also install Testing Library, for tests of React components? Suggest yes
- If `package.json` lists `jest`, `ts-jest` or `jest-environment-jsdom`: remove them? They are a second Jest that `heft test` does not use. Suggest yes, unless a script in `package.json` uses them
- If `config/jest.config.json` extends something else than SPFx's rig: replace that? Do not go on without an answer

## Steps

1. Create a branch.
1. Install the package with the project's package manager. For npm:

   ```bash
   npm install --save-dev @andrewconnell/jest-config-spfx
   ```

   With Testing Library and React 18, also `npm install --save-dev @testing-library/react@16 @testing-library/dom@10 @testing-library/jest-dom`. With React 17, `npm install --save-dev @testing-library/react@12 @testing-library/jest-dom`.

   The test in step 4 also imports `@microsoft/sp-page-context`. If `package.json` does not list it, add it with the exact version of `@microsoft/sp-webpart-base` in `package.json`, for example `npm install --save-dev --save-exact @microsoft/sp-page-context@1.24.2`.

   Check: `package.json` lists them in `devDependencies`, and `@microsoft/sp-page-context` has the same version as `@microsoft/sp-webpart-base`. npm may also sort the other packages in the file, which is harmless.

1. Set `extends` in `config/jest.config.json`. If the file exists, change only that and keep everything else. If it does not, create it:

   ```json
   {
     "extends": "@andrewconnell/jest-config-spfx"
   }
   ```

   With Testing Library, the value is `@andrewconnell/jest-config-spfx/lib/react.json`.

   Check: the file is valid JSON, and every other setting that was there before is still there.

1. Add a test of one web part, if the project has a web part without a test. Copy `startWebPart.ts` from "Render a web part" in `README.md` to `src/test/startWebPart.ts`, unless it is there. It needs `@microsoft/sp-page-context` in `package.json`, from step 2. Next to the web part, create `<name>.test.ts`, or `.test.tsx` with React, as in the example below it. Replace the name of the web part, its properties, and the text that it must show. If the web part reads more from `this.context.pageContext` than the user's name, add that in `startWebPart.ts`.

   Check: the test looks for something that this web part really renders. Read its `render` method, and do not guess.

1. Run the tests:

   ```bash
   npx heft test --clean
   ```

   Check: the run passes, and the output has `PASS lib-commonjs/…` with the name of the new test, and a table with coverage. If it fails, look in "Troubleshooting" in `README.md`.

1. Prove that a failing test fails the build. Change the expected text in the new test, and run `npx heft test --clean`. Check: it ends with `1 Jest test failed`, and the exit code is not 0. Change the text back.
1. Run the project's production build, which is usually `npm run build`. Check: it passes.
1. `git status`. Check: it does not list `jest-output` or `lib-commonjs`. If it does, add them to `.gitignore`.
1. Commit `package.json`, the lockfile, `config/jest.config.json` and the test files. Push, and open a pull request.

## Undo

1. Remove the change:
   - If it is a commit of its own, revert the commit, and install again with the project's package manager (`npm install`)
   - Otherwise, set `extends` in `config/jest.config.json` back to what it was, or delete the file if you created it. Then delete the test files that you added, and run `npm uninstall` with the packages that you installed
1. Delete `lib-commonjs`. Otherwise SPFx 1.22 still runs the tests that you deleted.
1. `npx heft test --clean`. Check: it gives the same result as before you started.

## Hand back

- The pull request link
- Which of the two configs the project extends, and the packages that you installed
- The name of the web part that has a test, and the coverage in the table
- Anything you skipped, and why
