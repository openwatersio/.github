# Running CI on our own Macs

GitHub often has no Mac free, and its Macs are slow. Any Open Waters project with an Apple app can run its tests on a Mac of ours instead. Each job runs in a new virtual Mac that can't reach the Mac it runs on or the home network, and that is deleted when the job ends. When none of our Macs has room, or one goes away, GitHub's do the work.

Several Macs can share the work, and each one can work for every project. Signing and uploads stay on GitHub's Macs: no signing keys go on ours.

- [Add a Mac](#add-a-mac): make your Mac available to our projects
- [Add a project](#add-a-project): let a project use our Macs
- [Move Slackwater](#move-slackwater): what differs for a project with its own runners
- [Look after a Mac](#look-after-a-mac): pause, update or remove it

| File | What it is |
| --- | --- |
| [ci-mac.mjs](ci-mac.mjs) | The program each Mac runs. It needs only Node.js, [Tart](https://tart.run) for virtual Macs, and [Softnet](https://github.com/cirruslabs/softnet) for the network block. |
| [projects.json](projects.json) | The projects our Macs work for. |
| [ci-mac.test.mjs](ci-mac.test.mjs) | Its tests: `node --test ci-mac/` |

## What happens to a job

1. The project's workflow has a job called **Find a Mac**, which waits up to three minutes for one of ours to answer.
2. Every 15 seconds, the program on each Mac looks for such runs in all projects and takes the oldest. If there is enough memory and disk, it starts a copy of a prepared virtual Mac. From inside the copy, it tries to reach the Mac and the home network. If anything answers, it stops there.
3. It registers a runner for one job of that run, and marks the commit with a status named after the run. The workflow sees the status and sends the job.
4. When the job ends, the copy is deleted.

A test that fails on our Mac fails the run. It isn't tried again on GitHub's.

## How strangers' code is kept out

Our repositories are public. A pull request from a fork can change a workflow and name any runner, so what a workflow says isn't enough. These keep strangers' code off our Macs:

- **The runner group**, `ios-ci`, lets in one workflow file per project, as it is on `main`. GitHub enforces this, so a changed copy in a pull request gets no runner. The program checks the group before each job, and refuses if it lets in a workflow that isn't in `projects.json`.
- **That workflow file** decides which runs may use our Macs. A fork can call the copy on `main`, but can't change what it checks.
- **The program** starts a runner only for runs it trusts: `main`'s own commits and, where a project asks for it, pull requests that someone with write access opened from a branch in the repository. It never does so for forks, bots or Dependabot's branches.
- **The virtual Mac** is new for each job, holds no keys and is cut off from the home network. This also covers the packages that a job installs.
- **GitHub** asks for approval before it runs a workflow for anyone outside the organization. This is a setting in each repository.

Never register a runner outside this group, and never add a workflow to it that isn't on `main`.

## Add a Mac

You need to own the GitHub organization, and to be able to use `sudo` on the Mac. The Mac needs:

- Apple silicon, with macOS as new as the virtual Mac's or newer
- about 9 GB of memory that other programs aren't using while a job runs
- 200 GB of free disk
- Node.js 24
- to log in by itself after a restart, and not to sleep. A Mac that is asleep or off takes no jobs, and does no harm.

### 1. Get the program

```bash
git clone https://github.com/openwatersio/.github.git ~/openwaters-ci && cd ~/openwaters-ci
```

Run every later command from that folder.

### 2. Install Tart

This checks the download before it unpacks it.

```bash
mkdir -p ~/Applications ~/.config/ci-mac && cd "$(mktemp -d)" && curl -fsSLO https://github.com/cirruslabs/tart/releases/download/2.43.0/tart.tar.gz && echo "5816bc7d7c292bea1255a0f6a394d3765b07fe776ed899cf8e8de4459a2c1411  tart.tar.gz" | shasum -a 256 -c && tar xzf tart.tar.gz && mv tart.app ~/Applications/ && cd ~/openwaters-ci
```

### 3. Install the network block

Softnet has to start as root, so this asks for your password.

```bash
cd "$(mktemp -d)" && curl -fsSLO https://github.com/cirruslabs/softnet/releases/download/0.26.0/softnet.tar.gz && echo "8469759f9cdfaaba52a150b629877985129308461702bc074c3ad7727837db82  softnet.tar.gz" | shasum -a 256 -c && tar xzf softnet.tar.gz && sudo sh -c 'install -d -o root -g wheel -m 755 /usr/local/libexec /usr/local/libexec/ci-mac && install -o root -g wheel -m 4755 softnet /usr/local/libexec/ci-mac/softnet'; cd ~/openwaters-ci
```

### 4. Prepare the virtual Mac

The download is about 80 GB on disk. Choose the Xcode version that the projects need from [Cirrus Labs' images](https://github.com/cirruslabs/macos-image-templates), and name the copy after it.

```bash
alias tart=~/Applications/tart.app/Contents/MacOS/tart
tart clone ghcr.io/cirruslabs/macos-golden-gate-xcode:27.3 ci-mac-27.3
tart set ci-mac-27.3 --memory 8192 --cpu 6
tart run --no-graphics ci-mac-27.3
```

`tart run` keeps going until the virtual Mac is shut down. In a second terminal, install the iOS simulator if the image has none, then shut it down:

```bash
alias tart=~/Applications/tart.app/Contents/MacOS/tart
tart exec ci-mac-27.3 bash -lc 'xcrun simctl list devices available | grep iPhone || xcodebuild -downloadPlatform iOS'
tart stop ci-mac-27.3
```

### 5. Write the settings

Save this as `~/.config/ci-mac/config.json`, with your own user name in the path, and a `name` that no other Mac uses:

```json
{
  "name": "your-mac",
  "tart": "/Users/you/Applications/tart.app/Contents/MacOS/tart",
  "base": "ci-mac-27.3"
}
```

These are optional. `DEFAULTS` in [ci-mac.mjs](ci-mac.mjs) has the rest.

| Setting | What it does |
| --- | --- |
| `only` | The repositories this Mac works for, such as `["openwatersio/signalk-ui"]`. Without it, the Mac works for all of them. |
| `bases` | Another virtual Mac for a project that needs a different Xcode, such as `{ "openwatersio/slackwater-ios": "ci-mac-27.1" }`. |
| `limitMB` | The most memory that everything on the Mac may use together. A job doesn't start if it would go over this, and is stopped if it does. It starts as the Mac's own memory. `room`, below, counts compressed memory at its full size, so a Mac with many programs open can go somewhat higher. |
| `tartHome` | Where Tart keeps virtual Macs, if that isn't `~/.tart`, such as an external drive. Set `TART_HOME` to the same folder when you use `tart` yourself. |

See whether there is room now:

```bash
node ci-mac/ci-mac.mjs room
```

### 6. Prove the network block

Turn on **Remote Login** or **Screen Sharing** in System Settings if both are off, because the check needs something on this Mac that answers.

```bash
node ci-mac/ci-mac.mjs check
```

It starts a virtual Mac, and tries this Mac and its router from inside. Go on only if every line says `blocked` and it ends with `The network block works.` To see that the check can tell the difference, run it with `--without-network-block`, which should say `REACHED`.

### 7. Make a token

[Create a fine-grained token](https://github.com/settings/personal-access-tokens/new?name=ci-mac&description=Runs+CI+on+our+own+Mac&target_name=openwatersio&expires_in=366&actions=read&statuses=write&organization_self_hosted_runners=write). The link fills in everything but the repositories: choose **All repositories**, or only those in `projects.json`. Each Mac needs its own token, so that one can be taken away without the others.

It can read workflow runs, set commit statuses and register runners. It can't read or change code. It stays on the Mac and never goes into a virtual one. Copy it, then save it:

```bash
(umask 077 && pbpaste > ~/.config/ci-mac/token) && pbcopy < /dev/null
```

The token expires after a year. Put the date in your calendar.

### 8. Start it

```bash
node ci-mac/ci-mac.mjs install
```

It also starts when you log in. `~/Library/Logs/ci-mac/service.log` should end with `Waiting for jobs from`, and the projects.

To see it take a job, start a workflow that uses our Macs, and watch the log:

```bash
gh workflow run native.yml --repo openwatersio/signalk-ui --ref main
```

If two Macs answer the same run, one gets the job and the other stops a minute or so later.

## Add a project

### 1. Try the tests in a virtual Mac

Write the commands that the job will run in a script, and run it on a Mac that is set up. Stop the program there first, as in [Look after a Mac](#look-after-a-mac). This copies the last commit into a new virtual Mac, and doesn't involve GitHub:

```bash
node ci-mac/ci-mac.mjs try ~/code/your-project ~/your-script.sh
```

It says how long the job took and how much memory was in use. A virtual Mac has 8 GB of memory and starts with nothing but the image, so the script has to install Node.js and anything else it needs.

### 2. Put the tests in a file of their own

Our Macs take jobs from this file only. Call it `app.yml`, and keep everything that needs a Mac but no secrets in it:

```yaml
name: App

on:
  workflow_call:
    inputs:
      runner:
        type: string
        required: true
      ours:
        type: boolean
        default: false
    outputs:
      result:
        description: success or failure, or nothing if the Mac went away before the tests finished
        value: ${{ jobs.test.outputs.result }}

permissions:
  contents: read

jobs:
  test:
    name: Test
    # A pull request from a fork can call this file too, but can't change it. What may run on our Macs is decided here.
    if: >-
      !inputs.ours && inputs.runner == 'xcode-27'
      || inputs.ours && github.repository == 'openwatersio/your-project' && github.ref == 'refs/heads/main'
      && contains(fromJSON('["push", "schedule", "workflow_dispatch"]'), github.event_name)
    runs-on: ${{ inputs.runner }}
    timeout-minutes: 60
    # When one of ours goes away, GitHub's take over. The caller fails on a result of failure.
    continue-on-error: ${{ inputs.ours }}
    outputs:
      result: ${{ steps.result.outputs.result }}
    steps:
      - uses: actions/checkout@v7.0.1
        with:
          persist-credentials: false

      # The project's own steps go here.

      - id: result
        if: ${{ !cancelled() }}
        run: echo "result=$RESULT" >> "$GITHUB_OUTPUT"
        env:
          RESULT: ${{ job.status }}
```

### 3. Call it from the project's workflow

The program looks for these names, so keep `Find a Mac` and `on our Mac` as they are.

```yaml
  find-mac:
    name: Find a Mac
    if: >-
      vars.CI_MAC == 'on' && github.repository == 'openwatersio/your-project' && github.ref == 'refs/heads/main'
      && github.event_name != 'pull_request'
    runs-on: ubuntu-latest
    timeout-minutes: 5
    permissions:
      statuses: read
    outputs:
      label: ${{ steps.find.outputs.label }}
    steps:
      - id: find
        env:
          GH_TOKEN: ${{ github.token }}
          SHA: ${{ github.event.pull_request.head.sha || github.sha }}
          LABEL: ci-mac-${{ github.run_id }}-${{ github.run_attempt }}
        run: |
          for _ in $(seq 1 18); do
            if gh api "repos/$GITHUB_REPOSITORY/commits/$SHA/statuses?per_page=100" --jq '.[].context' | grep -qxF "$LABEL"; then
              echo "label=$LABEL" | tee -a "$GITHUB_OUTPUT"
              exit
            fi
            sleep 10
          done
          echo "None of our Macs has room, so GitHub's will do it."

  app-ours:
    name: App on our Mac
    needs: find-mac
    # Running only the failed jobs again brings back the last attempt's label, which no Mac answers to any more.
    if: needs.find-mac.outputs.label == format('ci-mac-{0}-{1}', github.run_id, github.run_attempt)
    uses: ./.github/workflows/app.yml
    with:
      runner: ${{ needs.find-mac.outputs.label }}
      ours: true

  app:
    name: App
    needs: [find-mac, app-ours]
    if: ${{ !cancelled() && !needs.app-ours.outputs.result }}
    uses: ./.github/workflows/app.yml
    with:
      runner: xcode-27

  # The one check to require, because either of the jobs above can be skipped.
  tested:
    name: App tested
    needs: [app-ours, app]
    if: always()
    runs-on: ubuntu-latest
    timeout-minutes: 5
    steps:
      - run: '[[ $RESULT == success ]]'
        env:
          RESULT: ${{ needs.app-ours.outputs.result || needs.app.outputs.result }}
```

Each run gets one job on our Macs. A project that tests on several devices runs them one after another in that job, or leaves some to GitHub's Macs.

### 4. Let it in

Do this in order. A Mac refuses every job while the group has a workflow that its own list doesn't.

1. Merge the project's workflow files to `main`. Nothing changes yet, because `CI_MAC` isn't set there.
2. In the project's **Settings > Actions > General**, choose **Require approval for all external contributors**.
3. Add the project to [projects.json](projects.json) in a pull request here. `workflow` is the file from step 2, `callers` are the workflows that call it, and `minutes` is its time limit if that isn't 60.

   ```json
   { "repo": "openwatersio/your-project", "workflow": "app.yml", "callers": ["ci.yml"] }
   ```

4. After that is merged, run this on every Mac:

   ```bash
   cd ~/openwaters-ci && git pull && node ci-mac/ci-mac.mjs install
   ```

5. In the organization's **Settings > Actions > Runner groups > ios-ci**, add the repository, and add `openwatersio/your-project/.github/workflows/app.yml@refs/heads/main` to the workflows.
6. If a Mac's token covers only some repositories, add this one to it on GitHub.
7. Turn it on, and start a run on `main`:

   ```bash
   gh variable set CI_MAC --repo openwatersio/your-project --body on
   ```

### Pull requests

By default our Macs test only `main`. To let them test the team's pull requests too:

- Add `"pullRequests": true` to the project in `projects.json`.
- In `app.yml`, replace the last two lines of the `if` with the condition below. In `find-mac`, use the same condition without `inputs.ours &&`, and keep `vars.CI_MAC == 'on'`.

  ```yaml
      || inputs.ours && github.repository == 'openwatersio/your-project'
      && (github.ref == 'refs/heads/main' && contains(fromJSON('["push", "schedule", "workflow_dispatch"]'), github.event_name)
      || github.event_name == 'pull_request' && github.event.pull_request.head.repo.full_name == github.repository
      && github.event.pull_request.user.type == 'User' && !startsWith(github.head_ref, 'dependabot/'))
  ```

- In `app-ours`, call the copy on `main`, because that is the only one the group lets in: `uses: openwatersio/your-project/.github/workflows/app.yml@main`

A pull request that changes `app.yml` is then tested on our Macs with the steps from `main`. Its own steps run on GitHub's.

## Move Slackwater

[slackwater-ios](https://github.com/openwatersio/slackwater-ios) has [its own runners](https://github.com/openwatersio/slackwater-ios/blob/main/scripts/ci-runner/README.md), which run jobs directly on a Mac as the person who is logged in. A job there can read that person's files, including the token that registers the runners. Here a job gets a virtual Mac with nothing in it.

Its fast tests, on an iPhone, pass in a virtual Mac with 8 GB of memory and Xcode 27.3: 1,831 tests in 56 minutes, with the build. That is about as long as they take on the Mac itself. While they run, that Mac takes nothing else, so other projects' jobs go to another Mac of ours or to GitHub's.

Follow [Add a project](#add-a-project) and [Pull requests](#pull-requests), with these differences:

1. **Xcode.** Slackwater pins Xcode 27.1 and iOS 27.0 in `ci.yml`, as `CI_XCODE_VERSION` and `CI_SIM_OS`. On each Mac that works for it, [prepare a virtual Mac](#4-prepare-the-virtual-mac) from the `27.1` image, called `ci-mac-27.1`. Check that it has the iOS 27.0 simulator with `xcrun simctl list runtimes`, and add this to `config.json`:

   ```json
   "bases": { "openwatersio/slackwater-ios": "ci-mac-27.1" }
   ```

   A Mac that shouldn't work for Slackwater lists its other projects in `only`.

2. **`app.yml`.** Start from the `studio` job in `ci.yml`, for the iPhone only. Set `timeout-minutes: 90`. Leave out what only the old runners need: **Clean the slot**, **Installed runner scripts match the checkout** and **Name the slot's device**, the simulator warm-up that uses that device, and everything that reads `SLACKWATER_CI_SLOT`. Add `actions/setup-node` with `node-version-file: mise.toml`, because the virtual Mac has no Node.js. Without `SLACKWATER_SIMS`, `scripts/test.sh` makes its own simulator, and runs two at a time in 8 GB.

   On GitHub's Macs the suite is split over several jobs, so `app.yml` is only for ours here. Take `!inputs.ours && inputs.runner == 'xcode-27'` out of its `if`.

3. **`ci.yml`.** Replace the `route` and `studio` jobs with `find-mac` and `app-ours`, which also need `changes` and its `app` output. Keep the `build` and `app` jobs, which split the tests over several of GitHub's Macs:

   - They run when `!cancelled()`, the app changed, and `app-ours` has no `result`.
   - On a push to `main`, the iPad's part of `app` always runs on GitHub's Macs, because both devices would take two hours in one job.
   - **Required checks** passes when the result of `app-ours` is `success`, or `build` and `app` both succeed. On a push to `main`, it also needs the iPad's part.

4. **`projects.json`.**

   ```json
   { "repo": "openwatersio/slackwater-ios", "workflow": "app.yml", "callers": ["ci.yml"], "pullRequests": true, "minutes": 90 }
   ```

5. **Switch over.** Set `CI_STUDIO` to `off` before the new workflow merges, so that nothing waits for the old runners. Then follow [Let it in](#4-let-it-in). `nightly.yml` stays as it is, because it signs the app.

6. **Remove the old runners** after a push to `main` and a pull request have both passed on the new setup. On the Mac that has them, for each slot (two, unless it was installed with more):

   ```bash
   for slot in 1 2; do launchctl bootout gui/$(id -u)/io.openwaters.slackwater.ci-runner.$slot; rm ~/Library/LaunchAgents/io.openwaters.slackwater.ci-runner.$slot.plist; done
   ```

   Then remove `studio-1` and `studio-2` in the repository's **Settings > Actions > Runners**, delete their token on GitHub, and delete it from the Mac:

   ```bash
   security delete-generic-password -s slackwater-ci-runner -a runner
   ```

   Delete `~/actions-runner/studio-1` and `studio-2`, and the `SlackwaterCI-` simulators in Xcode. In the repository, delete `scripts/ci-runner`, its tests in `ci.yml`, the checks of those scripts in `scripts/test-shards.test.rb`, the `studio` label in `.github/actionlint.yaml` and the `CI_STUDIO` variable.

## Look after a Mac

**Pause it.** It finishes the job it has, and takes no more until you delete the file:

```bash
touch ~/.config/ci-mac/paused
```

`check` and `try` need the program stopped, because only one virtual Mac runs at a time. Start it again with `install`:

```bash
launchctl bootout gui/$(id -u)/io.openwaters.ci-mac
```

**Stop using our Macs for a project.** Runs go straight to GitHub's Macs, without the wait:

```bash
gh variable set CI_MAC --repo openwatersio/your-project --body off
```

**Update the program.** It runs from its own copy, so a change here reaches a Mac only when someone runs this there. Read what changed first.

```bash
cd ~/openwaters-ci && git pull && node ci-mac/ci-mac.mjs install
```

**Update the virtual Mac** once a month, and when a project moves to another Xcode. GitHub stops giving jobs to a runner 63 days after a newer one comes out. Pause the Mac, [prepare a new one](#4-prepare-the-virtual-mac) under a new name, set `base` or `bases` to it, run `install` and delete `paused`. After a job has passed, delete the old one with `tart delete`.

**Remove it.**

1. Stop the program: `node ci-mac/ci-mac.mjs uninstall`
2. Delete its token on GitHub.
3. Delete the virtual Macs with `tart delete`, then `~/.config/ci-mac`, `~/.local/share/ci-mac` and `~/Library/Logs/ci-mac`.
4. Remove Softnet: `sudo rm -r /usr/local/libexec/ci-mac`

**When something is wrong**, look in `~/Library/Logs/ci-mac`. `service.log` has what the program did, and there is a log from GitHub's runner for each of the last 20 jobs.

| What you see | What to do |
| --- | --- |
| `Leaving … for now` | The Mac has no room. The run goes to GitHub's Macs after three minutes. |
| `The runner group … lets in …` | The group has a workflow that this Mac's list doesn't. Update the program, or take the workflow out of the group. |
| `Too few places … answered` | Turn on Remote Login or Screen Sharing. |
| A run waits on "on our Mac" for a long time | The Mac went away just before it got the job. It takes the job when it is back. Otherwise, cancel the run and start it again. |
| Our Mac went away in the middle of a job | Nothing. GitHub takes about 10 minutes to notice, then uses its own Macs. |
| Tests failed on our Mac, and you want to try again | Run all jobs again, not only the failed ones. |
