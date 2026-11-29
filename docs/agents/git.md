# Git workflow

How branches, worktrees, stacked pull requests and merges work across Open Waters repos. Merge methods and branch rules on GitHub are in the [repository standards](../../REPOSITORY_STANDARDS.md#repository-settings). Where a repo's `CONTRIBUTING.md` documents its own procedure for any of this, that procedure wins.

## Worktrees

Create each worktree under the primary checkout's `.worktrees/` directory, running from the primary checkout's root, and start it from the branch it will merge into: `git worktree add --no-track .worktrees/<name> -b <branch> origin/<base>`, and publish the branch under its own name with `git push -u origin <branch>` once it has commits. Without `--no-track` the new branch tracks its base, so a plain `git pull` pulls the base, and a plain `git push` fails or, under `push.default=upstream`, pushes to the base. For work on a fork headed upstream, the base and default branch are the upstream remote's, such as `upstream/<default>`, wherever this doc says `origin`. The base is the repo's default branch (`gh repo view --json defaultBranchRef -q .defaultBranchRef.name`), which isn't always `main`, or the lower branch for a [stacked pull request](#stacked-pull-requests). When the repo's `.gitignore` doesn't list `.worktrees/`, add it to `.git/info/exclude` rather than committing it in unrelated work.

## Removing a worktree

Remove a worktree only when nothing in it exists solely there:

- Its commits are on the default branch: after a `git fetch`, `git merge-base --is-ancestor <branch> origin/<default>` succeeds. This check alone decides removal, with or without a pull request. A branch that fails it keeps its worktree, pushed or not, unless a maintainer says to drop it; a dropped branch that was pushed and has no pull request is also deleted from the remote with `git push origin --delete <branch>`.
- `git status --short --ignored` shows nothing that isn't reproducible. `git worktree remove` refuses while tracked or untracked changes remain, but deletes ignored files, such as a local `.env` or a `tmp/` report, without asking. Copy anything worth keeping out first. Don't commit scratch files to get past the refusal.

`git worktree remove` keeps the branch. Delete the branch only once the same ancestor check passes.

## Stacked pull requests

When work builds on an open pull request, branch from that pull request's branch and set it as the new pull request's base, unless a maintainer says otherwise.

When a lower pull request merges and its branch is deleted, GitHub retargets the pull requests above it to the merged pull request's base, which is the next branch down the stack, not always the default branch. A repo that doesn't delete merged head branches leaves them on the old base. After each lower merge, read the upper pull request's base with `gh pr view <n> --json baseRefName`, set it with `gh pr edit <n> --base <branch>` when it's wrong, and check freshness against that base.

Don't rewrite the history of a branch that has stacked branches above it.

## Merge state

Read a pull request's state from GitHub before acting on it: `gh pr view <n> --json state,mergedAt,baseRefName,headRefOid,mergeStateStatus`. Never infer that a pull request merged because a related or stacked one did. Its work has landed when `state` is `MERGED` and, after a `git fetch`, its head commit is an ancestor of the default branch: `git merge-base --is-ancestor <headRefOid> origin/<default>`. The head commit works where no local branch exists and after GitHub deletes the remote one. A pull request merged into another feature branch shows `MERGED` and keeps that `baseRefName` for good, so only the ancestor check says whether its work reached the default branch.

A pull request is mergeable when `mergeStateStatus` is `CLEAN`, read after the last push. A check that passed before its base moved doesn't count: update the branch, wait for CI, and read it again.

## Merging and squashing

Merge pull requests with a merge commit. GitHub's squash and rebase merges rewrite the branch's commits, which strands the branches stacked on it and breaks the ancestor check above.

When a branch's commits are incremental steps toward one change, squash them locally, with a clean working tree and index, onto the point the branch started from:

```sh
git reset --soft "$(git merge-base origin/<base> HEAD)"
git commit
```

Resetting to `origin/<base>` itself instead would put the branch's tree on top of the base's newer commits and silently revert them. Squash before pushing where you can. A branch already pushed is pushed again with `git push --force-with-lease --force-if-includes`, which refuses when someone else's commits arrived since your last look. Never force-push a branch that has other branches stacked on it. Keep separate commits when their messages are history worth keeping.

## Conflicts

Resolve conflicts in place in the merge or rebase that raised them, then commit or continue. Taking one side of a single file with `git checkout --ours <path>` or `git checkout --theirs <path>` is part of resolving. Don't stash, switch branches, or reset partway through, because that drops the merge state and the resolutions made so far.

Don't merge a generated file by hand. Regenerate it from the committed inputs with the procedure its repo's `CONTRIBUTING.md` documents, then run the checks that procedure names, and `npm run validate` where the repo has it. Don't resolve a conflict with a [`refresh:<name>`](commands.md#workspace-verbs) script that fetches from a source: it brings unreviewed upstream data into the merge. Take the base's side, which is `--theirs` when merging the base into the branch and `--ours` when rebasing the branch onto it, and refresh in a separate commit that is reviewed on its own.

## Other people's repositories

In pull requests, commits, issues and comments headed for a repository outside openwatersio, leave out AI attribution: no agent `Co-Authored-By:` trailer, no "Generated with" footer, no `Claude-Session:` trailer or session URL, and no mention of the agent. What counts is where the work lands, so commits made on an openwatersio fork for an upstream pull request follow this rule too. When the destination project's contribution policy asks contributors to disclose AI use, such as [LLVM's](https://llvm.org/docs/AIToolPolicy.html), disclose it the way that policy asks instead. A session trailer or session URL is never the disclosure. Work that stays in openwatersio repositories keeps the trailer, as the [pr-writing skill](../../skills/pr-writing/SKILL.md) says.
