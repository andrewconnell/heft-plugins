---
description: Squash-merge a GitHub PR using the repo's title + related-footer convention (with cross-repo autolinks).
argument-hint: <pr-number | owner/repo#number | pr-url> [extra related refs…]
---
# SQUASH-MERGE A PULL REQUEST

Squash-merge a pull request following this repo's established convention: a title that carries the PR number, and a `related` footer listing every issue and PR the work traces back to — using GitHub's cross-repo autolink form for references that live in a *different* repo than the one being merged.

## INPUTS

Parse `$ARGUMENTS`:

- **PR identifier** (required): a bare number (`217`), a fully-qualified ref (`owner/other-repo#116`), or a PR URL. A bare number targets **this** repo (the `nameWithOwner` from `gh repo view --json nameWithOwner`); a qualified ref / URL names the repo explicitly.
- **Extra related refs** (optional): any additional `#NNN` or `owner/repo#NNN` the user wants in the footer.

If no PR identifier is given, resolve the PR for the **current branch** (`gh pr view --json number,url`). If that fails, ask the user for the PR.

## CONVENTIONS

Manual work that cannot be done from the repo belongs in the PR body under one of two headings, so this command can find it deterministically:

```markdown
## Before merge
- [ ] gh variable set EXAMPLE_VARIABLE --body 'value'

## After merge
- [ ] gh variable delete OLD_VARIABLE
```

Prefix an item with `🚨 MERGE BLOCKER` when skipping it breaks the next release or CI run. Checked items (`- [x]`) are treated as already done and skipped.

A PR without these headings still works — step 8 falls back to the plan/spec file, the commit bodies, the linked issues, and inference over the diff — but those sources are fuzzier. Prefer the headings.

## INSTRUCTIONS

1. **Resolve** the target `<repo>` and `<num>`. Resolve **this** repo once with `gh repo view --json nameWithOwner -q .nameWithOwner` and refer to it as `<this-repo>` below. Fetch context: `gh pr view <num> --repo <repo> --json title,body,url,commits,state,mergeable,headRefName,headRefOid,isCrossRepository,closingIssuesReferences,changedFiles`. Abort with a clear message if the PR is not `OPEN` or not `MERGEABLE`.

   Then save the title and branch name to files. Whoever opened the PR wrote both, and the shell runs `$(…)` and backticks inside double quotes, so later steps read these files into variables instead of putting the text in a command:

   ```bash
   tmp=$(mktemp -d) && echo "$tmp"
   gh pr view <num> --repo <repo> --json title -q .title > "$tmp/title"
   gh pr view <num> --repo <repo> --json headRefName -q .headRefName > "$tmp/head"
   gh api --paginate "repos/<repo>/pulls/<num>/files" -q '.[].filename' > "$tmp/files"
   wc -l < "$tmp/files"
   ```

   The last line must equal `changedFiles`. `gh pr view --json files` is not used, because it stops at 100 files.

   `<tmp>` below is the printed folder. Variables don't persist between Bash calls, so each command reads the files again.

   **Is it a release PR?** In `<this-repo>`, a branch that starts with `release-please--` is one, and merging it publishes a package to npm. Go on only when the user named this PR in their own message. An agent that works unattended never merges one (`CLAUDE.md` → *Releases*).

1. **Compose the squash title** — exactly:

   ```text
   <PR title> (#<num>)
   ```

   e.g. `feat(stylelint): add a files option (#204)`. Do **not** invent or reword the PR title itself.

1. **Check the version impact** — but only when `<repo>` is `<this-repo>`. For any other repo, skip this step and report "version impact: n/a — different repo" in the confirmation instead.

   release-please reads the squash title and the changed files. A package gets a new version only when the PR changes a file in its folder, which is a key of `packages` in `release-please-config.json`, **and** the title has one of these types:

   | Title | Version before 1.0.0 | Version from 1.0.0 |
   | --- | --- | --- |
   | `fix:` | patch | patch |
   | `feat:` | minor | minor |
   | `perf:`, `revert:` | patch | patch |
   | any type with `!`, or a `BREAKING CHANGE:` footer | minor | major |
   | any other type | none | none |

   A `Release-As: X.Y.Z` footer sets the version itself. Look for both footers in the PR body and the commit messages, since step 7 carries them into the squash commit. Compare `<tmp>/files` with the package folders. The current versions are in `.release-please-manifest.json`. For a release PR, report the package and the version that it publishes instead.

   Fold the result into step 9's confirmation block. Then **sanity-check the level against the diff** and speak up if it looks wrong:

   - a `fix:` that adds a plugin option is a `feat:`
   - a removed or renamed option, a changed default, or a build that fails where it passed before is breaking → needs `!`
   - a `feat:` or `fix:` that changes nothing for the plugin's users releases a version for nothing → `chore:` or `refactor:`
   - `refactor:`, `chore:`, `test:`, `ci:`, `build:` and `docs:` do **not** bump. That is usually right, but flag it when the change actually alters behavior.

   Advise only — never block the merge on this. If the level looks wrong, the fix is to retitle the PR before merging. After a retitle, write `<tmp>/title` again and repeat this step. If the check can't run, report "version impact: unavailable" and go on.

1. **Gather the related refs** for the footer, de-duplicated:
   - The PR's **own number**.
   - Every `related|closes|fixes #NNN` (or `owner/repo#NNN`) trailer found in the PR body **and** in the squashed commit messages (`.commits[].messageBody`).
   - Any linked tracking issue / sub-issue you can identify from that context.
   - Any **extra refs** the user passed in `$ARGUMENTS`.

1. **Resolve each ref's state and decide its trailer.** For every ref gathered in step 4, look it up in its owning repo. Refs come from PR text, so use one in a command only when the number is all digits and the repo matches `[A-Za-z0-9-]+/[A-Za-z0-9._-]+`; report any other as `state unknown`:

   ```bash
   gh issue view <number> --repo <owning-repo> --json number,state,title
   ```

   `gh issue view` resolves pull requests too, and a PR reports `MERGED` where an issue reports `CLOSED` — treat any `MERGED` result as "this ref is a PR, not an issue; nothing to close". If a lookup fails (404, no access), carry the ref into the footer unchanged and report it as `state unknown`. A lookup failure must never block anything.

   Also read what GitHub will auto-close on its own, from `closingIssuesReferences` in step 1's output. That field reflects closing keywords in the **PR body**, not the squash message you are composing — they are two independent close paths, and an issue closed by either is closed. An issue already listed there needs no promotion.

   Present every `OPEN` ref and ask which this PR fully resolves. Emit those as `closes <ref>`; everything else stays `related <ref>`. **Default to `related`** when the user does not say — over-closing is worse than under-closing, since reopening is manual.

   Track cross-repo refs promoted to `closes` separately: **GitHub does not auto-close across repositories**, so `closes owner/repo#N` is inert on merge. Each one is a guaranteed entry in the post-merge re-check (step 12).

1. **Apply cross-repo autolink formatting** — this is the important part:
   - A ref whose home repo **is** `<repo>` (the merge target) → bare `#NNN`.
   - A ref whose home repo is a **different** repo → fully-qualified `owner/repo#NNN` so GitHub renders it as a cross-repo autolink (a bare `#NNN` would wrongly resolve inside `<repo>`).
   - When unsure which repo a ref belongs to, verify with `gh issue view <ref> --repo <candidate>` rather than guessing.
   - Example: squashing an `owner/other-repo` PR that traces back to a `<this-repo>` issue 169 → the footer needs `related <this-repo>#169`, not `related #169`.

1. **Build the body**: a concise 1–3 line summary of what the PR does (drawn from its body/intent — do not paste the whole description), then every `BREAKING CHANGE:` and `Release-As:` footer from the PR body and the squashed commits, then a blank line, then one `related <ref>` trailer per line, then a blank line, then every distinct `Co-Authored-By:` trailer from the squashed commits (`.commits[].messageBody`), one per line, in the order they first appear. Write it to `<tmp>/body.md` with the Write tool, and again whenever the user changes it.

   `--body-file` replaces the message GitHub would build, which lists each commit with its trailers, so a footer or trailer left out here never reaches the squash commit, and release-please never sees it. Match trailers without regard to case (`Co-authored-by:` counts) and drop exact duplicates. When no commit carries one, omit the block.

1. **Harvest the manual actions.** Collect every step the operator must perform by hand, deduplicating across sources. Search these four sourced channels, in precedence order — an item found in an earlier channel wins:

   1. **PR body headings** — `## Before merge` / `## After merge` and close variants (`### After the merge`, `## Post-merge`, `## Pre-merge`). Capture both prose bullets and `- [ ]` task items; skip `- [x]`.
   1. **Linked plan/spec** — any `docs/superpowers/{plans,specs}/….md` path referenced in the PR body, plus the sibling path implied by it: a linked spec `…/specs/issue-NNN-…-design.md` implies the plan `…/plans/issue-NNN-….md`, and vice versa. Also try the paths matching the issue number in the footer refs or in `<headRefName>`. The PR body often links only one of the pair, and the `🚨 MERGE BLOCKER` is as likely to live in the plan as the spec.

      These files usually exist only on the PR branch, not on the base branch, so reading them from the working directory silently fails. Fetch each from the head ref instead. Refuse, and report, any `<path>` that does not match `docs/superpowers/(plans|specs)/[A-Za-z0-9._-]+\.md`:

      ```bash
      head=$(cat "<tmp>/head")
      gh api --method GET "repos/<repo>/contents/<path>" -f ref="$head" \
        --jq '.content' | base64 -d
      ```

      Pull its `Manual steps at hand-off`, `operator checklist`, and `🚨 MERGE BLOCKER` blocks. **Report any path you could not read** — a silently-dropped source is indistinguishable from a clean harvest.
   1. **Squashed commit bodies** — `.commits[].messageBody` from step 1.
   1. **Linked issue bodies** — the issues already resolved in step 5.

   Then run **one bounded inference pass** over the diff:

   ```bash
   gh pr diff <num> --repo <repo> --name-only
   gh pr diff <num> --repo <repo>
   ```

   Look for changes implying out-of-repo action: a newly referenced `vars.*` / `secrets.*` with no creation anywhere, an integration removed while its credential is left behind, a renamed required job implying a ruleset update, or a release config change implying a manual tag. **Cap inference at 3 items.** Tag each `inferred` and phrase it as a question, never an assertion — "the diff references `vars.EXAMPLE_FOO`; does that variable exist?" — so noise stays visually separable from sourced items and is cheap to dismiss.

   **Classify** each item:

   - **🚨 blocker** — an explicit `MERGE BLOCKER` marker is present, or skipping it breaks the next release or CI run.
   - **⚙️ after-merge** — items found under an "after merge" heading, or that are only meaningful once the squash lands.
   - **⏳ parallel-safe** — every other **pre-merge** item. These can be run now, in another terminal, while the merge proceeds.

   **Verify** what is mechanically checkable, using **read-only commands only** — `gh variable list`, `gh secret list`, `gh repo view`, file existence. Never run the checklist item itself.

   ```bash
   gh variable list --repo <repo> --json name -q '.[].name'
   gh secret list --repo <repo> --json name -q '.[].name'
   ```

   Every verification command must be scoped to `<repo>` — an unscoped check silently verifies whichever repository the working directory happens to point at, which can fabricate a false `✓` against the wrong repo.

   Mark each item `✓` (already satisfied), `✗` (confirmed not satisfied), or `–` (no mechanical check exists). Give `✓`/`✗` a one-line evidence string. **An item with no checkable form is `–`, never `✗`** — absence of a check is not evidence of failure.

1. **Confirm before merging.** Render **one** block and take **one** approval. Merging is irreversible and outward-facing — wait for explicit approval, and re-render then re-confirm if the user changes any ref, wording, or disposition.

   Order the block most-urgent-first:

   ```text
   🚨 BLOCKERS (2)
     ✗ gh variable set EXAMPLE_ID --body 'value'
         verified: not present in `gh variable list --repo …`
     ✓ gh variable set OTHER_ID --body '…'
         verified: already exists

   ⏳ PARALLEL-SAFE (2) — run these now, in another terminal
     – add the DNS record for the site
         no mechanical check
     ✗ inferred: the diff references `vars.EXAMPLE_FOO`; does that variable
       exist?
         verified: not present in `gh variable list --repo …`

   SUBJECT  <subject>
   BODY     <body>
   AUTHORS  Co-Authored-By: Claude <noreply@anthropic.com>

   CHECKS   12 passed, 1 skipped
   VERSION  contributes a `minor` bump to `heft-stylelint-plugin` (currently 0.1.0)
   ISSUES   closes #320 · related #197 · related owner/other-repo#116
            · related #212 (state unknown)
   PLANS    removes docs/superpowers/plans/issue-320-20260805-….md

   $ gh pr merge 347 --repo <this-repo> --squash \
       --match-head-commit <sha> --subject "$title (#347)" \
       --body-file <tmp>/body.md --delete-branch

   Proceed with merge? [y/N]
   ```

   Omit any bucket that is empty rather than printing a zero count, and omit the `PLANS` line when step 10 has no plan to remove. The `AUTHORS` line repeats the `Co-Authored-By:` trailers that end the body (step 7), so a missing one shows before the merge; print `AUTHORS  none` when the commits carry none.

   `CHECKS` sums up `gh pr checks <num> --repo <repo>`. Name each check that failed or still runs. In `<this-repo>`, `checks` and `title` are required, and GitHub refuses the merge until both pass. `checks` is **not listed** until every other job has finished, so a list without it is not a pass. Wait for both before you ask for approval, and never use `--admin` to get around them. The loop takes up to 20 minutes, so run it in the background, and start it again if it is cut off:

   ```bash
   for i in $(seq 1 80); do
     gh pr checks <num> --repo <repo> --json name,bucket \
       -q '[.[] | select(.name == "checks" or .name == "title")] | length == 2 and all(.bucket != "pending")' |
       grep -q true && break
     sleep 15
   done
   gh pr checks <num> --repo <repo>
   ```

   In `<this-repo>`, if `checks` or `title` is still missing or pending after the loop, stop and report which one. Do not ask for approval.

   For a release PR, put `🚨 PUBLISHES <package> <version> to npm` first.

   When step 7 carries a `BREAKING CHANGE:` or `Release-As:` footer, repeat it on the `VERSION` line.

   Render the version impact as a contribution, never as a final version — a standing release PR may already be higher, since release-please takes the max level across all unreleased commits.

   **This gate never hard-blocks** — the same "advise only" contract the version check follows. But when a 🚨 blocker is `✗`-verified, a bare "yes" is not enough: name the unsatisfied blocker and require an explicit "merge anyway" before proceeding. A `–` blocker needs no acknowledgment; the command has no evidence either way.

1. **Remove the plan, then merge.**

    Superpowers plans never reach `main` (`.claude/rules/SUPERPOWERS.md`). Skip this removal when `<repo>` is not `<this-repo>`, or when no path in `<tmp>/files` matches `docs/superpowers/plans/*.md`; report the skip. Step 8 has already read the plans from the head ref, so removing them now loses nothing — they stay recoverable from the PR's commits.

    Otherwise, delete every matching plan on the PR's head branch, in one commit, and push. A PR can carry several plans. When `isCrossRepository` is true, the branch is in a fork: stop, and ask the author to remove the plan.

    Work in the branch's worktree when one has it checked out (`git worktree list --porcelain`), else in a throwaway worktree that you remove afterwards (`git fetch -q origin "refs/heads/$head"`, then `git worktree add --detach <dir> FETCH_HEAD`). `git rev-parse HEAD` there must equal `headRefOid` from step 1. If it does not, the branch has commits that nobody approved: stop, and start again from step 1.

    Stop also if a file under `docs/superpowers/plans/` in `<tmp>/files` is missing from the list below, since its name has characters this command refuses:

    ```bash
    head=$(cat "<tmp>/head")
    grep -E '^docs/superpowers/plans/[A-Za-z0-9._-]+\.md$' "<tmp>/files" > "<tmp>/plans"
    cat "<tmp>/plans"
    git rm --pathspec-from-file="<tmp>/plans" &&
      git commit -m "docs: remove superpowers plan" -m "related #<num>" &&
      git push origin "HEAD:refs/heads/$head"
    ```

    Do not add `[skip ci]` to this commit. The push makes it the PR's new head, and the required checks (`checks` and `title`) must report on it: a skipped workflow leaves them pending and blocks the merge. Wait for both again with the loop from step 9.

    If a required check fails, or is still missing or pending after the loop, stop and report. Do not merge.

    If the worktree is dirty, the commit fails, or the push is rejected, stop and report — do not merge with the plan still on the branch, and never force-push.

    Then merge. `<sha>` is `headRefOid` from step 1, or the plan commit when you pushed one, so that a commit pushed after the approval stops the merge. The first two lines check that the title is still the one that was approved; when they differ, go back to step 3:

    ```bash
    title=$(cat "<tmp>/title")
    [ "$(gh pr view <num> --repo <repo> --json title -q .title)" = "$title" ] &&
    gh pr merge <num> --repo <repo> --squash --match-head-commit <sha> \
      --subject "$title (#<num>)" --body-file "<tmp>/body.md" --delete-branch
    ```

    `--delete-branch` removes only the remote branch here, because `--repo` is set. Step 11 removes the local one.

    Confirm that the merge happened, and capture the squash-commit SHA, called `<squash-sha>` below — steps 12 and 13 both need it, and step 12 writes it into a public comment:

    ```bash
    gh pr view <num> --repo <repo> --json state,mergeCommit -q '.state + " " + .mergeCommit.oid'
    ```

    Unless it prints `MERGED` and a SHA, stop and report. Do not clean up anything.

1. **Clean up the local branch and worktree.** Skip this entire step unless `<repo>` is `<this-repo>` **and** the local clone has the branch **and** `isCrossRepository` is false — a different repo's branch does not exist here, and a fork's branch can share its name with an unrelated local one. Report each skip; never swallow one silently.

    ```bash
    head=$(cat "<tmp>/head")
    worktree=$(git worktree list --porcelain |
      grep -Fx -B2 "branch refs/heads/$head" | sed -n 's/^worktree //p')
    echo "$worktree"
    ```

    That prints the worktree that has the PR's branch checked out. Start every command below with the same two assignments, then:

    - **No worktree has it checked out?** That is the common case for a branch that was never worked on in a worktree. Skip the removal and go straight to deleting the branch.
    - **Dirty?** If `git -C "$worktree" status --porcelain` prints anything, **skip and report**. Never force; uncommitted work is not yours to discard.
    - **Ignored files?** `git worktree remove` deletes them without asking. If `git -C "$worktree" status --porcelain --ignored` lists anything that an install, a build or a test cannot make again, such as notes, a `.env` file or `.superpowers/`, **skip and report** it. `node_modules/`, `lib/`, `dist/`, `temp/` and the like are safe to lose.
    - **Is it the current working directory, or does the cwd sit inside it?** `cd` to the main checkout, the first entry of `git worktree list`, and go on. If that is not possible, skip and report. A worktree cannot remove itself.
    - **Otherwise:**

      ```bash
      git worktree remove -- "$worktree"
      ```

    Then delete the branch, unless its worktree is still there. `<sha>` is the one that step 10 passed to `--match-head-commit`, not `<squash-sha>`:

    ```bash
    git merge-base --is-ancestor "refs/heads/$head" <sha> && git branch -D -- "$head"
    ```

    Finally, regardless of which branches above were taken:

    ```bash
    git fetch --prune
    ```

    `git branch -d` cannot do this: a squash merge makes a new commit, so git always sees the branch as unmerged. The `merge-base` check takes its place. It passes only when every commit on the local branch was part of what was merged. If it fails, the branch has commits that were not part of the PR, or `<sha>` is not in the local clone: keep the branch, report it and move on.

1. **Re-check the referenced issues.** Re-resolve each ref from step 5:

    ```bash
    gh issue view <number> --repo <owning-repo> --json number,state,title
    ```

    Issues GitHub auto-closed show `✓`. Anything still `OPEN` that the operator marked resolved is listed as **one batch offer** — not one prompt per issue. Every cross-repo `closes` lands here by construction, since GitHub never auto-closes across repositories.

    On approval, for each accepted issue:

    ```bash
    gh issue comment <number> --repo <owning-repo> \
      --body "Resolved by <squash-sha> (<repo>#<num>)."
    gh issue close <number> --repo <owning-repo>
    ```

    Comment first, then close — the comment is the audit trail, and a close without one is a dead end for whoever reads the issue later.

1. **Report** the resulting squash-commit SHA and confirm the merge. Summarize what cleanup actually happened, including anything skipped and why ("worktree left intact — uncommitted changes"). Note if a companion PR in another repo is now unblocked (e.g. a "merge only after …" gate).

1. **Print the after-merge checklist.** Print the `⚙️ after-merge` bucket from step 8 **last**, so it is the final thing on screen and does not scroll away behind the merge output:

    ```text
    ⚙️ AFTER MERGE (1)
      – gh variable delete OLD_VARIABLE
    ```

    Render each item as a copy-pasteable command wherever the source gave one. **Never execute them.** If the bucket is empty, say so in one line rather than printing an empty heading.

## SAFETY RULES

- **Never paste a PR title, body, branch name or path into a command.** Read it into a variable or a file, and quote the variable. Refuse a `<path>` that does not match `docs/superpowers/(plans|specs)/[A-Za-z0-9._-]+\.md`. The same goes for text from commits, issues and file names.
- **Never merge a release PR** of this repo that the user did not name. Merging it publishes to npm.
- **An agent that merges on its own** also needs a review by a second agent, with its findings fixed (`CLAUDE.md` → *Working unattended*).
- **Never execute a manual checklist item** on the operator's behalf. Only read-only verification commands run automatically.
- **Never `git branch -D` without the `merge-base` check** from step 11 in the same command. A failed check is information, not an obstacle.
- **Never `git worktree remove --force`.**
- **Never remove a worktree with uncommitted changes**, with ignored files that cannot be made again, or that is the current working directory.
- **Never hard-block a merge** over a manual checklist item or the version advice. Those are advisory; a blocker requires acknowledgment, not compliance. The other stops in this file are real.
- **Skip all local cleanup** when the merge target is a different repo.
- **Never merge with a superpowers plan still on the branch** in this repo; if removing it fails, stop and report.
- **Never close an issue without asking**, and never close one the operator did not mark as resolved.

## NOTES

- This command deletes the PR's remote branch, and — only when merging in this repo — its local branch and `.claude/worktrees/` worktree, under the guards in step 11. A dirty worktree is always left intact. `/clean_gone` is not a substitute: it forces removals that this command refuses.
- Superpowers plans are working files: step 10 removes them from the PR branch so they never reach `main`. ADRs and specs link to the PR, not the plan.
- The suffix is `(#<num>)`, the form that GitHub adds itself. Pass it in `--subject`: without it, GitHub uses the commit's own message when the PR has only one commit.
