# Bundle size guard: plan

Issue #25. Package `@andrewconnell/heft-bundle-size-plugin`.

## Found in real builds (SPFx 1.22.2 and 1.24.2)

- Production names are `[name]_[contenthash].js` and `chunk.[name]_[contenthash].js`. Webpack's asset info has the hash. Localized files are `[name]_[locale]_[md5].js`, without a hash in the asset info
- SPFx adds each file to the compilation twice: in `dist`, and as `../release/assets/…`
- A chunk without a `webpackChunkName` is `chunk.393` in production and has another name in development
- `heft start` adds about 165 KB of dev server code to each entry
- The accessor's `onEmitStats` does not run in watch mode

## Design

- `onConfigure` adds a webpack plugin that reads the sizes in webpack's `done` hook. An error goes to `compilation.errors`, so that Heft reports it in normal builds and in watch mode
- A bundle is one `.js`, `.mjs` or `.css` file in the output folder. Its name is the file name without the hash and `.js`. Sizes are raw bytes
- `limits`: an object, bundle name to whole number of bytes. A name that the build does not have fails the build and lists the names, unless the build has only some locales
- `baselineFile`: written when it does not exist or has no sizes for this kind of build, and never changed after that. Delete it to update it. A damaged file fails the build. A build with errors, or with `--locales`, does not write it
- `runIn`: `production`, `development` or `both`. `heft start` never checks

## Steps

1. Scaffold, options schema
1. `sizes.ts` (names and sizes) and `baseline.ts` (read, write, compare), tests first
1. `BundleSizePlugin.ts`, tests on Microsoft's own webpack task, watch mode included
1. Test project: pass, over the limit, unknown name, baseline compared and saved, damaged baseline, runIn, misspelled option
1. README, RUNBOOK, package notes, ADR for how a plugin reads webpack's result
1. All checks on SPFx 1.24 and 1.22, remove this plan, pull request
