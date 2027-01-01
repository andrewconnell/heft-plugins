# CLAUDE.md

Notes for work on `@andrewconnell/heft-license-checker-plugin`. The rules for every plugin are in [`PLUGIN.md`](../../.claude/rules/PLUGIN.md), and the options and the report's format are in [`README.md`](README.md).

## Files

- `src/packages.ts`: finds the production packages in `node_modules`
- `src/licenses.ts`: reads a license, parses SPDX expressions, and compares with `allowed`
- `src/exceptions.ts`: the `exceptions` option
- `src/printable.ts`: cleans and shortens a text from a package for the output
- `src/report.ts`: writes the report
- `src/LicenseCheckerPlugin.ts`: the Heft plugin, which reports or fails

## Decisions

- **The packages are those of `npm install --omit=dev`,** with optional peers that are installed. On new SPFx 1.22 and 1.24 projects the report has exactly the packages of `npm ls --omit=dev --all`. Compare again when you change `packages.ts`
- **Packages in an installed package's own `node_modules` count, named or not.** npm puts only what that package needs there. A linked folder also has its development packages there, so it is not searched. The ones that nothing names are added last, because npm also puts the needs of a package's needs there, and `neededBy` would be wrong
- **Every text from a package goes through `printable` before it is printed.** A license text can hold a line break and a false message
- **It reads `node_modules`, and no lockfile.** Each package manager has its own lockfile format, and not all of them have licenses
- **Licenses are compared as text.** There is no list of SPDX licenses or of related ones, which would get old. A license that is refused by mistake costs one entry. One that is accepted by mistake is not seen
- **Nothing is read from license files.** A guess from text can be wrong
- **Watch mode looks at the file that an install writes last,** such as `node_modules/.package-lock.json`. Watching the packages would start a check in the middle of an install
- **The report has no dates, paths or sizes,** so that people can commit it. A new field does not raise `FORMAT_VERSION`
- **A file with other content is never replaced,** because `reportFile` can name one by mistake, such as `package.json`

## When SPFx has a new version

The test project has the `allowed` list of the README. When it fails on a new SPFx version, change both, and the list in `RUNBOOK.md`.
