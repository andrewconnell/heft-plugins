# Contributing

## Issue first

[Open an issue](https://github.com/andrewconnell/heft-plugins/issues/new/choose) before you write code, and wait for an answer. For a new plugin or option, the issue has the problem, every option with its default, a build that must pass and a build that must fail.

This repo is public. Leave client names, tenant names and secrets out of issues, code and pull requests.

## Make a change

You need Node.js 22.22.2 or later, or 24.15.0 or later. From the root of the repo:

```bash
npx -y @microsoft/rush@5.183.0 install    # install from the lockfile
npx -y @microsoft/rush@5.183.0 rebuild    # build every package
npx -y @microsoft/rush@5.183.0 test       # test every package
node --test scripts/*.test.mts            # check the plugin rules
```

- To change a plugin, read the [plugin rules](.claude/rules/PLUGIN.md) first
- To add a plugin, start from the [template](templates/README.md)
- To test a plugin in an SPFx project, use the [test projects](test-projects/README.md)
- To change the site, see [the catalog site](docs/site.md)

## Open a pull request

- Target `main`, and link the issue
- Give it a [Conventional Commits](https://www.conventionalcommits.org/en/v1.0.0/) title of 50 characters or fewer, such as `fix(stylelint): read the ignore file`. The title decides the next version: see [Releasing](docs/releasing.md)
- Add tests for every change in behavior
- Do not change a `version` or a `CHANGELOG.md`. The release does that
