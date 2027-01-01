---
name: openwaters-review
description: Open Waters local code review before and during a pull request. Runs independent reviewers (Codex, Copilot, Claude) in parallel with a shared prompt, then verifies and fixes findings. Later rounds check only the fixes, for at most three rounds. Use before a branch is first pushed as a PR, and whenever later commits change behavior, data, or interfaces.
---

# Code review

Run the local review before a branch is first pushed as a PR, and again whenever later commits change behavior, data, or interfaces. Skip it for changes that can't affect behavior, such as docs, comments, formatting, or a merge with no conflicts in code. Prompts and skill text that agents follow are behavior, not docs. Obtain any authorization needed for external review before running, including for automatically triggered reviews; if it is missing, ask the user and record an unperformed review in the PR.

## Before writing code

Map the system before writing code, not during review: every other writer and reader of the data, files, caches, and APIs the change will touch; all the data those paths can produce; the upgrade from what is deployed; and what the tests and validation data will leave out. Design the change against that map. The review checks the map; it is not where the change's reach gets discovered.

## Running a round

Start the review when the change is complete. One that grows between rounds never reviews clean.

Code for an experiment or a measurement, which may not be kept, is an exception to [the rule at the top of this skill](#code-review), on a first push and on later commits. Deliver its results first. Say that the code is unreviewed in the report of the results, and in the `Review` section when the code is in a pull request. Check the results against an independent reference, as the [rigor rules](../../docs/agents/rigor.md) ask, or say that none exists and which checks the results have had. Review the code before any of these: it merges to be kept, its output goes into anything the project publishes, or a method chosen from its results ships.

For Open Waters repositories, an explicit request to run Open Waters review authorizes the review workflow for the requested repository and change, including subsequent rounds that review fixes within that scope. It covers sending the diff, the PR title and body when available, and material the reviewers read to OpenAI Codex, GitHub Copilot, and Anthropic Claude. CLI configuration may route requests through other providers; check the configured destinations before running. Later rounds or selected reviewers may contact a subset. If the change, accessible material, or destinations exceed the user's authorization, obtain authorization for the expanded scope. A review triggered by the skill still needs applicable authorization; do not treat the skill itself as a user request.

Reviewers can read the live worktree, including ignored and untracked files, and Git history, including other refs and stashes. Codex and Copilot may be able to read outside the worktree, and other reviewers may also see outside file metadata. Reviewers can send material they read to their services. Before running, check the worktree, PR text, other refs and stashes for secrets and private data; a public repository can still contain private local material. Do not expose sensitive content while checking. If sensitive or unauthorized material is accessible, stop until it is isolated from the selected reviewers. Stashing a file leaves it accessible through Git, and moving it elsewhere on the same filesystem does not isolate it from a reviewer with broader read access. Do not move or remove user files without permission. If access cannot be limited safely, explain the limitation and do not run the affected reviewers.

When sandbox escalation is needed, identify the repository and its visibility, the intended review scope, and the destinations for that round, and mention the user's request or prior authorization. If escalation is denied by the user or automatic approval, stop and report the denial; do not bypass it.

Run the [`review-branch`](review-branch) script that sits in this skill's directory, with the branch's worktree as the current directory. It reviews the working tree, committed or not, so a round never needs a commit. Independent, read-only reviewers run in parallel with [review-prompt.md](review-prompt.md). It prints the report directory, then each reviewer's report path, or `FAILED` with the path to that reviewer's log.

- The first round runs `review-branch`: Codex, Copilot, Claude Opus and Claude Sonnet review the whole change against the merge base.
- A later round runs `review-branch --after=<report directory of the round before>`: Opus and Sonnet review only what changed since that round. First write `findings.md` in that directory, including findings from all reviewers, retries and focused follow-ups: one line per finding with its file:line and claim, then fixed, dismissed with the reason, or left open. List each remaining coverage gap as open. Reviewers repeat a listed finding only when they can show its fix or reason is wrong.
- Pass a base branch when it is not `origin/main`, such as `upstream/<default>` for work on a fork. For a remote-tracking base the script fetches that branch first and stops if the fetch fails; `--no-fetch` reviews against the cached ref when you are offline, and the report should say so. A base that names a local branch is used as it is. Run a round in the background; it takes minutes.
- Do not edit the worktree while a round runs. The reviewers read the live files.

Read every report in full. A reviewer that failed, skipped step 1, or reported a partial map has not completed its review. If fewer than two reviewers completed, resolve failures where possible and rerun failed reviewers; use focused follow-ups for partial maps instead of repeating an unchanged broad review. Do not retry or work around a denied escalation; report the denial instead. Combine retry and focused findings and coverage gaps in the original round's `findings.md`. Count a partial review as complete only if its gaps are closed on the same snapshot; otherwise report the limit. A round has complete coverage only when at least two reviewers completed; focused reports alone are not whole-change reviews. A round where the script reports it could not read the pull request hasn't fully reviewed the change either. The script needs `gh` installed and logged in; fix what stopped it and run the round again.

When a map is partial, before editing the worktree use `review-branch --only=codex --focus="<specific unchecked paths and behavior>" --focus-from=<original report directory> <original base>` for a focused follow-up against the same base and unchanged worktree. Another available reviewer can be selected if Codex is unavailable. Divide large gaps into bounded areas and check their interfaces; combine the reports without counting a focused follow-up as a whole-change review. If the worktree has changed, a focused follow-up using a report for the current snapshot can check the gap on that snapshot; otherwise report it as a review limit. A later round that checks only fixes does not cover it. When a dependency matters, inspect an authorized local checkout at the exact version in use if accessible to the reviewer; otherwise report the gap. If it is unavailable or a gap remains, report the review limit; do not call the map complete. Repeating the same broad review does not address a scope or access limit.

Do not write your own review prompt. Change [review-prompt.md](review-prompt.md) instead, so every reviewer gets the same one.

## Acting on findings

- Check each finding against the code or data before fixing or dismissing it. Fix the real ones, look for the same class of bug elsewhere, and add a test that fails without the fix.
- Don't close a finding with a guard, threshold, hold or filter that lets this branch's run pass without records another org repository produces wrong. Fix the cause in that repository, as [Fix it where it starts](../../docs/agents/rigor.md) says, through a change its maintainers review, and tell the user what is wrong and where. The finding is closed once this branch's run reads the corrected data, with each wrong record fixed or removed at the source, and the guard is undone or stops the run. Until then the branch is a draft pull request at most, unless the guard is an urgent hotfix that meets [Reserve workarounds for urgent hotfixes](../../docs/agents/rigor.md).
- Keep each fix as small as its finding. One that adds a mechanism (a thread, a timeout, a cache, a retry) is a design change: map it first.
- Rate each finding yourself; the reviewer's severity is a claim. Run another round only when a fix for a high or medium finding changed behavior. Low findings, and fixes to comments, docs, or tests, do not trigger one: fix them when cheap and list the rest in the PR's `Review` section. `--after` refuses a fourth round, and a round after the merge base moved. If the third still finds high or medium issues, bring them to the user, with the change as a draft pull request at most: the change is too large or was not mapped well enough.
- Whether another round runs is your decision, made by the rules above from what changed since the last completed round. Don't ask the user whether to run one, or whether the pull request is ready. Write the decision and its reason in the PR's `Review` section. When you bring findings to the user, state the findings, not how many rounds ran.
- Commit once the review is clean, and keep review history out of commit messages. Report to the user what each reviewer found, what you fixed, and what you dismissed with the reason.
- When a reviewer on the pull request (such as GitHub Copilot) finds something the local reviews missed, record the check so the miss does not repeat:
  - If it depends on this project's data, stack, or domain, add it to the `Review checks` section of the repository's CONTRIBUTING.md, which every local reviewer reads.
  - If it would apply to any project, find the class in [review-prompt.md](review-prompt.md) it belongs to and sharpen that class's wording or examples. Add a new class only when the miss fits none of them. Keep the prompt general: each class names a kind of defect, not one project's case.

## Reporting review in the PR

Every PR description must include a `Review` section. Keep it current when creating or updating the PR, with:

- Completed round counts and the reviewers/models in each round. List focused follow-ups and partial maps separately from completed whole-change rounds. List skipped or failed attempts separately; they are not completed reviews.
- Main findings by reviewer or round, what was fixed, what was dismissed and why, and any unresolved findings.
- Review limits, such as static-only inspection or restricted tool access, and verification run after fixes.
- When a change affects which tests run, compare the job summary or test artifact with the suite the job is meant to cover. Report executed and skipped counts, and name missing cases when the change targets specific tests. Treat unexplained gaps as unresolved findings. Follow affected jobs through completion and update the PR with their results. Identify any suite left unverified by a failed or cancelled job.
- Changes made after the last model review, their verification, and whether another model review ran.

If no review completed, say so and explain why. Summarize the extent of review actually performed rather than implying unperformed checks or approval.
