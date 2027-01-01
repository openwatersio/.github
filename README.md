# Open Waters shared files

Skills, conventions and organization files shared by the [Open Waters](https://github.com/openwatersio) repositories. If you're contributing to one of them, [install the skills](#install-the-skills) so your coding agent can review and write changes the way we do.

## What's here

- [skills/](skills/): [Agent Skills](https://agentskills.io) for coding agents.
  - [openwaters-review](skills/openwaters-review/SKILL.md) reviews a branch with several independent AI reviewers before it becomes a pull request.
  - [pr-writing](skills/pr-writing/SKILL.md) covers pull requests, issues, commit messages and docs.
  - [code-comments](skills/code-comments/SKILL.md) covers when and how to comment code.
- [agents/](agents/): Claude Code subagents.
- [docs/agents/](docs/agents/README.md): conventions for people and agents, including [rigor](docs/agents/rigor.md), [git workflow](docs/agents/git.md), [writing style](docs/agents/writing-style.md) and [releases](docs/agents/releases.md).
- [REPOSITORY_STANDARDS.md](REPOSITORY_STANDARDS.md): the files, settings and workflows each repository should have.
- [profile/](profile/README.md): the page shown at [github.com/openwatersio](https://github.com/openwatersio).

Each repository's `CONTRIBUTING.md` has its own setup, checks and review notes. Where it differs from the conventions here, follow the repository.

## Install the skills

The skills come as one plugin, `openwaters`. Run the commands for your coding agent in a terminal, then start a new session.

### Claude Code

```sh
claude plugin marketplace add openwatersio/.github
claude plugin install openwaters@openwaters
```

To update automatically, open `/plugin` in a session, select **Marketplaces**, choose **openwaters**, and enable auto-update. This plugin also installs the subagents.

### Codex

```sh
codex plugin marketplace add openwatersio/.github
codex plugin add openwaters@openwaters
```

In the Codex desktop app, you can install **openwaters** from the Plugins directory instead of running the second command. To update, run `codex plugin marketplace upgrade openwaters`, then restart Codex.

### GitHub Copilot CLI

```sh
copilot plugin marketplace add openwatersio/.github
copilot plugin install openwaters@openwaters
```

To update, run `copilot plugin update openwaters@openwaters`. To update at the start of each session instead, set `autoUpdate` to `true` on the `openwaters` entry under `extraKnownMarketplaces` in `~/.copilot/settings.json`, and keep the entry's `source` as it is.

### Other agents

Each skill is a folder of plain files. Clone this repository and point your agent at the skill's `SKILL.md`.

## Review a change before opening a pull request

`openwaters-review` runs the reviewers through their command-line tools, so it needs:

- At least two of its reviewers working. Codex, Copilot and Claude Code each need their CLI installed and signed in. Claude Code alone is enough, because it reviews with both Opus and Sonnet. Reviewers whose CLI isn't installed are skipped.
- The [GitHub CLI](https://cli.github.com), signed in, to read the pull request's description.

The reviewers run on your own accounts and count toward your usage. They send your change, and other files they read, to OpenAI, GitHub and Anthropic. They can read untracked and ignored files too, so keep secrets out of the checkout.

From your branch, ask your agent:

> Run the openwaters-review skill on this branch.

If you work from a fork, add the Open Waters repository as a remote named `upstream` and ask for a review against its default branch:

> Run the openwaters-review skill on this branch against upstream/main.

The agent checks each finding, fixes the real ones, and writes up the result for the `Review` section of your pull request. [SKILL.md](skills/openwaters-review/SKILL.md) has the full process, including which changes don't need a review.
