# Git workflow

How branches, worktrees, stacked pull requests and merges work across Open Waters repos. Merge methods and branch rules on GitHub are in the [repository standards](../../REPOSITORY_STANDARDS.md#repository-settings).

## Worktrees

Create each worktree under the repo's own `.worktrees/` directory: `git worktree add .worktrees/<name> -b <branch> origin/main`. A repo lists `.worktrees/` in its `.gitignore`; add it when it's missing. Don't create worktrees beside the repo. When cleaning up, list them with `git worktree list` and remove them with `git worktree remove`, which keeps the branch.

Before removing a worktree, check that its work exists somewhere else: the branch's pull request merged, or its commits are on the remote. Commit uncommitted changes to the branch first, because removing the worktree deletes them.

## Stacked pull requests

When work builds on an open pull request, branch from that pull request's branch and set it as the new pull request's base, not `main`, unless a maintainer says otherwise. When the lower pull request merges, GitHub deletes its branch and retargets the next pull request to `main`, because repos [delete merged head branches](../../REPOSITORY_STANDARDS.md#repository-settings).

## Merge state

Read a pull request's state from GitHub before acting on it: `gh pr view <n> --json state,mergedAt,mergeStateStatus`. Never infer that a pull request merged because a related or stacked one did. Clean up a branch or worktree only after its own pull request shows `MERGED`.

A pull request is mergeable when `mergeStateStatus` is `CLEAN`, read after the last push. A check that passed before `main` moved doesn't count: update the branch, wait for CI, and read it again.

## Squashing

Don't squash-merge on GitHub. When a branch's commits are incremental steps toward one change, squash them locally before pushing, with `git rebase -i` or `git reset --soft`, then merge the pull request with a merge commit. Keep separate commits when their messages are history worth keeping.

## Conflicts

Resolve conflicts in place in the merge or rebase that raised them, then commit or continue. Never stash, check out files from another branch, or reset partway through a merge, because that drops the merge state and the resolutions made so far.

A conflicted generated file isn't merged by hand. Take either side, rerun the script that produces it (the workspace's `refresh:<name>` script, or the export script its repo's `CONTRIBUTING.md` names), and run `npm run validate` where the repo has it. See [command names](commands.md#workspace-verbs).

## Other people's repositories

In pull requests, commits, issues and comments on repositories outside openwatersio, leave out AI attribution: no `Co-Authored-By:` trailer for an agent, no "Generated with" footer, and no mention of the agent that wrote it. Open Waters repositories keep the trailer, as the [pr-writing skill](../../skills/pr-writing/SKILL.md) says.
