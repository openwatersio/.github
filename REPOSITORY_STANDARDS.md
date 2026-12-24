# Open Waters Repository Standards

This is the advisory baseline for creating and auditing Open Waters repositories. Apply it with
judgment: report differences and intentional exceptions, and change files or settings only when
asked. It is not an enforcement manifest.

## How to use this document

1. Classify the repository. Use tier 3 unless promotion is explicit.
2. Inspect its tracked files, metadata, workflows, Dependabot configuration, Actions lockfile coverage, and the pins the lockfile does not cover.
3. Inspect its live GitHub settings, security features, and effective rulesets.
4. For npm packages, inspect the public package and confirm npm trusted-publisher settings when
   authorized. Public metadata alone cannot verify them.
5. Report compliant items, deviations, intentional exceptions, and proposed changes.

An unavailable API, setting, or permission is **not verified**, never compliant by assumption.

## Repository tiers

Tiers describe visibility and contribution posture, not engineering quality.

- **Tier 1 — promoted public product.** Listed in the organization README and has a dedicated
  landing page.
- **Tier 2 — supported shared component.** Listed in the organization README; a dedicated
  landing page is optional.
- **Tier 3 — maintained utility.** Discoverable through GitHub or its package registry and open
  to contributions, but not actively promoted in the organization README.

Tier 3 is the default. Record tier 1 and tier 2 promotions here when they happen.

| Repository | Tier | Landing page |
| --- | --- | --- |
| `aiscast` | 1 | [openwaters.io/ais](https://openwaters.io/ais/) |
| `almanac` | 1 | [openwaters.io/sky](https://openwaters.io/sky) |
| `crowd-depth` | 1 | [openwaters.io/bathymetry](https://openwaters.io/bathymetry/crowd-depth) |
| `seamap` | 1 | [openwaters.io/charts/seamap](https://openwaters.io/charts/seamap/) |
| `seascape` | 1 | [openwaters.io/charts/seascape](https://openwaters.io/charts/seascape) |
| `slackwater` | 1 | [openwaters.io/tides/slackwater](https://openwaters.io/tides/slackwater/) |
| `slackwater-android` | 1 | [slackwater.xyz](https://slackwater.xyz) |
| `slackwater-database` | 1 | [openwaters.io/tides/database](https://openwaters.io/tides/database) |
| `slackwater-ios` | 1 | [slackwater.xyz](https://slackwater.xyz) |

Landing pages live in [`openwatersio/openwaters.io`](https://github.com/openwatersio/openwaters.io) under `website/src/pages/`, not in the library repository: `slackwater` is `tides/slackwater.astro`, `slackwater-database` is `tides/database.astro`, `aiscast` is `ais/index.astro`, and `almanac` is `sky/index.astro`. The library repository points at its page through its GitHub homepage URL. `slackwater-ios` and `slackwater-android` are the exception, with their landing page in the `slackwater.xyz` repository.

## Required files

Every repository tracks:

- `README.md` with its purpose, use, development, and release basics.
- `CONTRIBUTING.md` as the canonical project instructions for humans and coding agents alike: a link to the shared [rigor rules](https://github.com/openwatersio/.github/blob/main/docs/agents/rigor.md) by that absolute URL with what the project adds to them, layout, build, checks, releases, review checks, and gotchas. See [docs/agents/agent-instructions.md](docs/agents/agent-instructions.md).
- `AGENTS.md` and `CLAUDE.md` as short pointers to `CONTRIBUTING.md`, so every agent harness finds it.
- `LICENSE` when the repository is public.

The organization `.github` repository may provide `SECURITY.md` or other default community files
when Open Waters has an actual policy to state. Do not add placeholder policies. Inherited files
do not replace the repository-specific files above.

## Marketing skills

Everyone working in Open Waters repositories uses the relevant [Marketing Skills](https://github.com/coreyhaines31/marketingskills) to assist with marketing work, including product positioning, landing pages, copy, SEO, App Store listings, launches, pricing, onboarding, and analytics. Agents apply the matching skills proactively when a task falls within their scope. Setup and usage live in [docs/agents/marketing.md](docs/agents/marketing.md); link that guidance from the repository's `CONTRIBUTING.md` alongside the other shared conventions.

## Repository metadata

Every repository has a concise description and useful topics.

- A tier 1 GitHub homepage points to its dedicated landing page.
- A tier 2 or tier 3 npm repository points its GitHub homepage to its npm package page unless a
  better landing page exists.
- A non-npm repository may leave the GitHub homepage empty unless it has a meaningful product or
  documentation page.
- An npm package's `package.json.homepage` points to `https://openwaters.io` by default, or to its
  dedicated product or documentation page. It does not duplicate the npm package URL.

## Repository settings

Use these defaults for every tier:

- Wikis off.
- Issues on.
- Projects off; enable them only when a larger project needs them.
- Suggest updating pull-request branches on.
- Auto-merge on.
- Automatically delete merged head branches on.
- Automatically close linked issues when a pull request merges on.
- Merge commits only: squash merging and rebase merging off. Squash a branch's incremental commits locally, as [Merging and squashing](docs/agents/git.md#merging-and-squashing) describes.
- Merge commits use the pull-request title as the commit title and leave the message blank (`merge_commit_title: PR_TITLE`, `merge_commit_message: BLANK`). The description stays on the pull request, where it can still be edited; the branch's own commits carry their messages into history.

## Branch and release-tag rulesets

The default branch:

- Requires a pull request.
- Requires the repository's CI check when one exists and requires the branch to be current.
- Blocks force-pushes and deletion.
- Requires one approving review for tiers 1 and 2.
- Requires zero approving reviews for tier 3, so a maintainer can merge a passing pull request
  without manufacturing another reviewer.
- Allows repository administrators to bypass the rules.

Release tags block updates and deletion while allowing new tags and repository-admin bypass.
Protect the pattern the repository actually releases:

- Single-package repositories such as `maritime-zones`: `v*`.
- Independently versioned monorepos using Changesets, such as `slackwater`: `*@*`.
- A repository releasing on more than one namespace protects them all in one ruleset. `slackwater`
  ships npm packages on `*@*` and a SwiftPM package on `v*`, so its `protect-release-tags`
  ruleset includes both patterns.

## Dependencies and GitHub Actions

Repositories using GitHub Actions include `.github/dependabot.yml` with a monthly
`github-actions` check. npm repositories also check npm dependencies weekly. Enable Dependabot
vulnerability alerts and security updates.

Group each ecosystem's routine version updates into a single pull request, so a month of action bumps or a week of npm bumps arrives as one review rather than a dozen. Restrict the catch-all group to `minor` and `patch`, which leaves unrelated majors to arrive one at a time. Repositories using Vitest should group `vitest` and `@vitest/*` separately, including major updates:

```yaml
version: 2
updates:
  - package-ecosystem: github-actions
    directory: /
    schedule:
      interval: monthly
    groups:
      actions:
        update-types: ["minor", "patch"]
        patterns: ["*"]
  - package-ecosystem: npm
    directory: /
    schedule:
      interval: weekly
    groups:
      vitest:
        patterns: ["vitest", "@vitest/*"]
      vitest-security:
        applies-to: security-updates
        patterns: ["vitest", "@vitest/*"]
      npm:
        update-types: ["minor", "patch"]
        patterns: ["*"]
```

A group is only worth reviewing if it is mergeable, and one major can make it permanently not.
A single breaking dependency holds every routine bump hostage behind work that belongs on its own
branch: `slackwater.xyz`'s first grouped run failed on a data package whose major doubled the
prerendered corpus, and took a wrangler patch and two harmless bumps down with it. Unrelated
majors each get their own pull request, their own build, and their own decision.

Vitest is an exception because its coverage providers and other companion packages require compatible runner versions. Put the Vitest groups before any catch-all group: Dependabot uses the first matching group. Leave `update-types` unset on `vitest` so majors stay with their companions. The separate `vitest-security` rule applies to security updates; a version-update group does not cover them. Keep unrelated packages such as `vite` out of these groups. See the [Dependabot grouping reference](https://docs.github.com/en/code-security/reference/supply-chain-security/dependabot-options-reference#groups).

Apply these rules in each repository's npm update entry, including entries for nested package directories. This recommendation is advisory; the organization `.github` repository does not supply an inherited Dependabot configuration. Verify the resulting dependency versions and lockfile, then run the repository's tests, including coverage or browser tests where configured. Grouping does not make a major upgrade compatible by itself.

Add other ecosystems the repository actually builds, such as `gomod`, on the same shape: one entry,
one group named for the ecosystem, matching every pattern within minor and patch. Keep the keys
unquoted and leave `open-pull-requests-limit` at its default, since grouping is what holds the
count down.

Specify every direct dependency as a range or a pin, never the `latest` tag. A `latest` specifier
resolves to whatever shipped that day, so it fights any cooldown the repository sets and Dependabot
proposes downgrades on a schedule. Scaffolding tools write `latest`; replace it on the first commit.

JavaScript repositories use npm and commit `package-lock.json`, so CI, Dependabot, and the checks below work the same way in every repository. Check the lockfile in CI on every pull request. A pull request can change what gets installed through the lockfile, and reviewers rarely read that diff. `npm ci` only checks the lockfile against `package.json`, and regenerating it keeps any existing `resolved` URL, so a tarball pointed at another host survives both. Run both of these checks, in a job that doesn't install dependencies first:

```yaml
- name: Check the lockfile regenerates from package.json
  run: |
    git ls-files --error-unmatch package-lock.json
    npm install --package-lock-only --ignore-scripts
    git diff --exit-code -- package-lock.json

- name: Check every package resolves from the npm registry
  run: npx -y lockfile-lint@5.0.1 --path package-lock.json --allowed-hosts npm --validate-https --validate-integrity --validate-package-names
```

[lockfile-lint](https://www.npmjs.com/package/lockfile-lint) fails on a package resolved from another host or over plain HTTP, one without a sha512 integrity hash, and one whose tarball is named for a different package. Dependabot can't see a version inside a `run:` line, so bump the pin by hand, to a release that has been out at least two weeks.

A dependency that installs another package under an npm alias, such as `"string-width-cjs": "npm:string-width@^4.2.0"`, fails the package-name check. Allow each alias the lockfile uses with `--allowed-package-name-aliases string-width-cjs:string-width`, and name the dependency that needs it in a comment beside the step.

Use [GitHub Actions workflow lockfiles](https://docs.github.com/en/actions/concepts/security/workflow-dependency-lockfiles) for repositories with workflows. Use readable release tags for actions, preferably full version tags, and commit `.github/workflows/actions.lock`. The lockfile pins covered actions to commits and the runner runs only the locked commits, so their `uses:` references do not also need full SHAs:

```yaml
- uses: cloudflare/wrangler-action@v4.1.3
```

Install `gh-actions-lock` with `gh extension install github/gh-actions-lock`. Add the [verification workflow](https://github.com/github/gh-actions-lock#quickstart), run `gh actions-lock` from the repository root to onboard all workflows, and commit its workflow changes and lockfile together. Onboard every workflow in the same change: verification fails for any workflow that uses an action without a lockfile entry. On first lock the extension narrows a major tag such as `v7` to the current full version tag unless `--no-narrow` is passed. Run `gh actions-lock --verify` and require the verification check on pull requests where appropriate. Rerun the extension when adding workflows or changing `uses:` dependencies; Dependabot regenerates the lockfile entry when it bumps an onboarded workflow's action, but does not onboard new workflows. Review changes to locked commits and repository identities, and never automate `--accept-moved`.

The lockfile does not cover cross-repository reusable workflow calls or container images. Pin reusable workflow calls to a full commit SHA and container images to a digest; the repository defining a reusable workflow needs its own lockfile for its actions. Dependabot does not update image references in workflows, so bump a container image digest by hand like a `run:`-line pin, to a release that has been out at least two weeks, and check during audits that the pinned image is still a supported release. Review local-action migration and Actions allowlists when onboarding. Follow the [extension's limitations](https://github.com/github/gh-actions-lock#limitations) and record any exceptions.

Until a repository is onboarded, pin third-party actions to a full commit SHA with a version comment; GitHub-maintained `actions/*` may use a major version tag. Dependabot manages action version updates.

Write a new workflow against each action's current release. Copying a version from an older repository
or from an example makes Dependabot's first run a stack of upgrade pull requests before the
workflow has run once. Check the latest release when writing the `uses:` line:

```sh
gh api repos/actions/checkout/releases/latest --jq .tag_name
```

### CLA bot allowlist

Organization owners maintain `CLA_BOT_ALLOWLIST` in the [organization Actions variables](https://github.com/organizations/openwatersio/settings/variables/actions). Scope it to the repositories enrolled in the Open Waters CLA App. Their workflows read `vars.CLA_BOT_ALLOWLIST` directly. Use this name only at the organization level because repository and environment variables with the same name can override it. [GitHub variable precedence](https://docs.github.com/en/actions/reference/workflows-and-actions/variables#configuration-variable-precedence)

Use a comma-separated list and add bot identities by exact login or co-author email. Record the entry added or removed and the reason in the related issue or change record, then rerun an affected CLA check and verify its result. Edits to the list take effect on subsequent CLA runs without a workflow PR.

Repository scope controls which workflows receive the value. Treat the list as public configuration because Actions variables can appear unmasked in workflow output. Keep credentials in Actions secrets. [GitHub Actions variables](https://docs.github.com/en/actions/concepts/workflows-and-actions/variables)

GitHub documents organization audit events for creating, updating, and removing Actions variables. Filter the audit log for `org.create_actions_variable`, `org.update_actions_variable`, or `org.remove_actions_variable` and look for the `CLA_BOT_ALLOWLIST` key. The event fields identify who made the change and when. Use the related change record for the entry and reason because the documented event fields omit the old and new values. [GitHub organization audit events](https://docs.github.com/en/organizations/keeping-your-organization-secure/managing-security-settings-for-your-organization/audit-log-events-for-your-organization)

### Node toolchains

For Node-only repositories and Node-only jobs within mixed repositories, use `actions/setup-node` with `node-version-file` pointing at a committed mise configuration. This requires setup-node v7.1.0 or newer. Keep the Node version used for ordinary CI and local development in `mise.toml`:

```toml
[tools]
node = "24"
```

```yaml
- uses: actions/checkout@v7
- uses: actions/setup-node@v7
  with:
    node-version-file: mise.toml
```

Choose the Node version the repository tests; `24` is an example. Add the configuration when a repository has none. If the repository uses `.mise.toml` or a configuration in a subdirectory, pass that actual path, relative to the checkout root. Checkout must run first. Omit `node-version` from the same step because it overrides `node-version-file`. Keep any required `cache`, `cache-dependency-path`, and `registry-url` settings.

Use this format when a job needs only Node even if the repository's mise configuration also declares other tools. setup-node reads `[tools].node`; it does not install other tools, honor a separate npm pin, or run mise tasks or environment configuration. Use native setup actions or runner-provided tools for other toolchains. Keep `jdx/mise-action` where the job needs mise-managed tools or behavior, such as `flatc` in slackwater-database or `spreet` in seamap. Remove it when installing Node is its only purpose.

Compatibility matrices may use explicit `node-version` inputs to exercise each supported version. A fixed release-only Node version can live in a separate committed mise configuration selected with `node-version-file`. Document toolchain differences and any separate npm installation in `CONTRIBUTING.md`; reading the ordinary development pin must not change a release requirement or narrow a compatibility test.

See setup-node's [version-file documentation](https://github.com/actions/setup-node/blob/v7.1.0/docs/advanced-usage.md#node-version-file) and [v7.1.0 release](https://github.com/actions/setup-node/releases/tag/v7.1.0).

### Swift toolchains

Document whether CI uses runner-provided Swift, Xcode or mise, and keep local compiler pins compatible with the tested Linux and Apple environments. Follow [the shared Swift toolchain guidance](docs/agents/swift.md) when choosing pins, changing runners or installers, testing cold and warm caches, or repairing an incompatible installation. Compiler versions and test commands remain repository-specific.

### iOS projects

Prefer a committed Xcode project using Apple's [native JSON project format](https://developer.apple.com/documentation/xcode/updating-your-xcode-project-configuration-file-format), `project.xcproj` inside the `.xcodeproj` bundle, for iOS apps and their watch and widget targets. Document a concrete reason in `CONTRIBUTING.md` when a repository uses XcodeGen or another project generator.

Commit shared schemes, test plans, the app's `Package.resolved`, and any file-based Info.plist inputs. Keep user-specific Xcode state and build outputs ignored. Maintain source and resource membership for every affected target when adding or removing files, and build directly from the committed project in local scripts and CI.

Use a committed mise configuration for development tool dependencies and their versions. Follow the [Node toolchain guidance](#node-toolchains) for sharing Node pins with CI and deciding when a mise action is needed. Swift Package Manager manages Swift package dependencies; mise manages development tools. Use the selected Xcode's Swift compiler and Apple SDKs for app builds, and document the tested Xcode version and selection in `CONTRIBUTING.md` and CI.

Tests that need a Mac but no secrets can run on [our own Macs](ci-mac/README.md), with GitHub's as the fallback. Don't register a runner outside that setup, because the repositories are public. Signing and uploads run on GitHub's Macs.

## npm packages and trusted publishing

Commit `package-lock.json`. Include these `package.json` fields:

- `description`
- `license`
- `repository`
- `bugs`
- `homepage`
- `keywords`
- An explicit `files` list
- `publishConfig.access: public`

CI uses `npm ci`, runs the package tests, and runs `npm pack --dry-run`.

Publish with npm trusted publishing through GitHub OIDC and provenance. Never store an
`NPM_TOKEN` or OTP in GitHub Actions. A simple publish workflow normally needs only:

```yaml
permissions:
  contents: read
  id-token: write
```

A Changesets workflow may also write contents and pull requests. New packages require one manual
first publish because npm cannot configure a trusted publisher before the package exists. Then
register the exact GitHub repository and workflow filename with npm.

Use [reviewed-version publishing or Changesets](docs/agents/npm-releases.md#release-systems). Package versions and lockfile updates land through a pull request before publication. A tag push, published GitHub Release, or default-branch dispatch may select the reviewed commit. Independently versioned monorepos may use a Changesets version PR. Generated data releases may document a committed version floor and deterministic vintage rule instead of committing each released version.

Publication never commits a version back to the default branch or moves or deletes a published release tag. Release automation uses the normal PR path without a branch or tag update bypass. Keep the repository-admin bypass for recovery. No particular build system, Node `engines` value, or release tool is required.

## Agent audit checklist

Report each item as compliant, a deviation, an intentional exception, or **not verified**:

- Repository tier and organization README visibility.
- Required local files.
- Rigor rules linked from `CONTRIBUTING.md` by absolute URL, with what [agent-instructions.md](docs/agents/agent-instructions.md) asks a project to add to them.
- Marketing skills guidance linked from `CONTRIBUTING.md`, and relevant skills used for marketing work. Installation on another contributor's machine is **not verified** unless checked there.
- Description, topics, GitHub homepage, and npm homepage when applicable.
- Issues, projects, wikis, merge methods (merge commits only), merge commit title and message, auto-merge, branch updates, branch deletion, and linked
  issue closing.
- Effective default-branch and release-tag rulesets, including admin bypass.
- Dependabot schedules, ecosystem groups restricted to minor and patch, vulnerability alerts,
  security updates, Actions lockfile coverage and verification, SHA pins for reusable workflow
  calls and for workflows in repositories not yet onboarded, container image digests on supported releases, the absence
  of `latest` specifiers, and the npm lockfile check in CI.
- Node setup through a committed mise version file, with documented compatibility and release exceptions; mise actions retained only where the job needs them.
- Swift compiler source, local pins and minimum mise version, with fresh-install evidence for installer or runner changes and documented Apple/platform coverage.
- iOS project format, documented generator exceptions, committed shared project inputs, and mise-managed development tools.
- npm metadata, package lock, CI, package dry run, OIDC permissions, absence of npm credentials,
  and trusted-publisher registration.
- Documented release system, version source, trigger, source-commit selection, tag/version agreement, and any generated-data exception. Flag default-branch write-backs, published-tag updates or deletion, and release automation bypasses; verify that the workflow works with the effective branch and tag rules.

Do not publish a package or create a release merely to test publishing.

## Exceptions

Variance is expected when a repository has a concrete need. Record the reason in the audit or
repository documentation. An exception does not silently redefine the baseline for other
repositories.
