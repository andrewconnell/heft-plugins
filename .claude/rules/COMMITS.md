# Commit Message Issue References

Commits that are part of tracked work must reference their GitHub issue in the footer, so history stays traceable back to the issue.

## Rule

Before committing, determine whether the change belongs to a tracked issue — infer it from the branch name, the current task/plan being executed, an explicitly mentioned issue number, or the work item being implemented. If it does, add a footer trailer:

- `related #NNN` — the commit contributes to the issue but doesn't, by itself, resolve it. Use this for most commits in multi-commit work.
- `closes #NNN` / `fixes #NNN` — **only** when this commit on its own fully resolves the issue and nothing else is needed to close it. (These auto-close when the commit reaches the default branch.)

One trailer per issue if a commit legitimately spans more than one.

Place the trailer(s) in the footer, below the Conventional-Commit body but before the `Co-Authored-By` line:

```
feat(stylelint): add a files option

- accept a list of globs, with today's glob as the default
- fail the build when the option is an empty list

related #16
```

## Title

- [Conventional Commits](https://www.conventionalcommits.org/en/v1.0.0/), at most 50 characters, no emoji.
- The scope is the package folder without `-plugin`: `feat(stylelint): …`. Leave it out for repo-wide work.
- Pull requests are squash merged, so the pull request title becomes the commit title on `main`. It follows the same rules.

## Scope — tag per commit, not per branch

A single branch often mixes issue work with unrelated chores (tooling, docs, config). Only add a reference to the commits that actually belong to the issue; leave unrelated commits unreferenced.

## When there is no issue

If the work isn't tracked by an issue (ad-hoc fix, incidental chore), don't invent a reference. If you're unsure whether an issue exists for the work, ask rather than guessing a number.
