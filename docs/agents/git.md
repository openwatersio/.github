# Git workflow

How branches, worktrees, stacked pull requests and merges work across Open Waters repos. Merge methods and branch rules on GitHub are in the [repository standards](../../REPOSITORY_STANDARDS.md#repository-settings). Where a repo's `CONTRIBUTING.md` documents its own procedure for any of this, that procedure wins. The commands below need Git 2.30 or newer.

## Remotes

`<base-remote>` is the remote that holds the branch the work merges into, and `origin` is where you push. In an openwatersio repo both are `origin`. For work on a fork headed upstream, `<base-remote>` is the upstream project's remote, usually `upstream`, while pushes, branch deletes and anything else that writes stay on `origin`. Fetch `<base-remote>` explicitly before reading its branches, because a plain `git fetch` fetches only the current branch's remote. Name the repo that owns the base in `gh` commands, `gh repo view <owner>/<repo>` and `gh pr view <n> -R <owner>/<repo>`, so a fork set as the default repo doesn't answer instead. Look up the default branch there: `gh repo view <owner>/<repo> --json defaultBranchRef -q .defaultBranchRef.name`. It isn't always `main`.

## Worktrees

Create each worktree under the primary checkout's `.worktrees/` directory, running from the primary checkout's root, and start it from the freshly fetched branch it will merge into:

```sh
git fetch <base-remote> <base>
git worktree add --no-track .worktrees/<name> -b <branch> <base-remote>/<base>
```

The base is the default branch, or the lower branch for a [stacked pull request](#stacked-pull-requests). Once the branch has commits, publish it under its own name with `git push -u origin <branch>`. Without `--no-track` the new branch tracks its base, so a plain `git pull` pulls the base, and a plain `git push` fails or, under `push.default=upstream`, pushes to the base. When the repo's `.gitignore` doesn't list `.worktrees/`, add it to `.git/info/exclude` rather than committing it in unrelated work.

## Removing a worktree

Remove a worktree only when nothing in it exists solely there:

- Its commits are on the default branch: after `git fetch <base-remote> <default>`, either `git merge-base --is-ancestor <branch> <base-remote>/<default>` succeeds, or the branch's pull request [landed](#merge-state) and the local branch tip is its `headRefOid`, with nothing committed after it. A branch that fails both keeps its worktree, pushed or not, unless a maintainer says to drop it.
- `git status --short --ignored --untracked-files=normal` shows nothing that isn't reproducible. Pass `--untracked-files=normal` explicitly: with `status.showUntrackedFiles=no` set, both plain `git status` and `git worktree remove` miss untracked files, and the removal deletes them without asking. Don't use `=all` here, which lists every file inside ignored directories such as `node_modules/` and buries the ones that matter. `git worktree remove` also deletes ignored files, such as a local `.env` or a `tmp/` report, in every case. Copy anything worth keeping out first. Don't commit scratch files to get past a refusal.

`git worktree remove` keeps the branch. Delete the local branch once the same check passes, with `git branch -D <branch>`: `-d` refuses a branch whose pull request was squash-merged even though its work landed. Delete a branch from `origin` only at the commit you checked, the pull request's `headRefOid` or the commit a maintainer reviewed when dropping a branch with no pull request: `git push --force-with-lease=<branch>:<sha> origin --delete <branch>`, which refuses if anyone has pushed to it since. After a merge GitHub has usually deleted the remote branch already, and the push fails with "remote ref does not exist"; that means there is nothing left to delete.

## Stacked pull requests

When work builds on an open pull request, branch from that pull request's branch and set it as the new pull request's base, unless a maintainer says otherwise.

When a lower pull request merges and its branch is deleted, GitHub retargets the pull requests above it to the merged pull request's base, which is the next branch down the stack, not always the default branch. A repo that doesn't delete merged head branches leaves them on the old base. After each lower merge, read the upper pull request's base with `gh pr view <n> --json baseRefName`, set it with `gh pr edit <n> --base <branch>` when it's wrong, and check freshness against that base.

Don't rewrite the history of a branch that has stacked branches above it. Bring its base in with `git merge`, not `git rebase`, and don't squash it.

## Merge state

Read a pull request's state from GitHub before acting on it: `gh pr view <n> --json state,mergedAt,baseRefName,headRefOid,mergeCommit,mergeStateStatus`. Never infer that a pull request merged because a related or stacked one did.

A pull request has landed when `state` is `MERGED` and its work is on the default branch. After fetching the default branch, check that the merge commit, `gh pr view <n> --json mergeCommit -q .mergeCommit.oid`, is an ancestor of it: `git merge-base --is-ancestor <merge-commit-oid> <base-remote>/<default>`. An empty `mergeCommit` means the pull request hasn't merged. That holds for a merge commit and for the single commit a squash or rebase merge leaves behind, which matters for pull requests merged before a repo turned those methods off and for upstream projects that still use them. A pull request merged into another feature branch shows `MERGED` and keeps that `baseRefName` for good, so only this check says whether its work reached the default branch.

A pull request is ready to merge when its required checks have passed on its latest commit and `mergeStateStatus` is `CLEAN`, or `HAS_HOOKS` where the repo runs pre-receive hooks. `UNKNOWN` means GitHub is still computing it: read it again. A check that passed before the base moved doesn't count: update the branch, wait for CI on the new commit, and read it again.

## Merging and squashing

Merge pull requests with a merge commit. GitHub's squash and rebase merges rewrite the branch's commits, which strands the branches stacked on it.

When a branch's commits are incremental steps toward one change, squash them locally, with a clean working tree and index, onto the point the branch started from:

```sh
git fetch <base-remote> <base>
git reset --soft "$(git merge-base <base-remote>/<base> HEAD)"
git commit
```

Fetch first: against a stale base the merge base is too old, and the squashed commit takes in base changes that arrived through an earlier "Update branch". Resetting to `<base-remote>/<base>` itself instead of the merge base would put the branch's tree on top of the base's newer commits and silently revert them. Squash before pushing where you can. A branch already pushed is pushed again with `git push --force-with-lease --force-if-includes`, which refuses when someone else's commits arrived since your last look. Never force-push a branch that has other branches stacked on it. Keep separate commits when their messages are history worth keeping.

## Conflicts

Resolve conflicts in place in the merge or rebase that raised them, then commit or continue. Taking one side of a single file with `git checkout --ours <path>` or `git checkout --theirs <path>` is part of resolving. Don't stash, switch branches, or reset partway through, because that drops the merge state and the resolutions made so far.

Don't merge a generated file by hand. Regenerate it from the committed inputs with the procedure its repo's `CONTRIBUTING.md` documents, then run the checks that procedure names, and `npm run validate` where the repo has it. Don't resolve a conflict with a [`refresh:<name>`](commands.md#workspace-verbs) script that fetches from a source: it brings unreviewed upstream data into the merge. Take the base's side, which is `--theirs` when merging the base into the branch and `--ours` when rebasing the branch onto it. When the branch changed that snapshot on purpose, run its refresh again after the merge, in a commit of its own that is reviewed like any other refresh.

## Other people's repositories

In pull requests, commits, issues and comments headed for a repository outside openwatersio, leave out AI attribution: no agent `Co-Authored-By:` trailer, no "Generated with" footer, no `Claude-Session:` trailer or session URL, and no mention of the agent. What counts is where the work lands, so commits made on an openwatersio fork for an upstream pull request follow this rule too, even when a harness adds the trailer by default. When the destination project's contribution policy asks contributors to disclose AI use, such as [LLVM's](https://llvm.org/docs/AIToolPolicy.html), disclose it the way that policy asks instead. A session trailer or session URL is never the disclosure. Work that stays in openwatersio repositories keeps the trailer, as the [pr-writing skill](../../skills/pr-writing/SKILL.md) says.
