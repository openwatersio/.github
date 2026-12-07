import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import unittest


SCRIPT = Path(__file__).with_name("review-branch")


class ReviewerSelectionTest(unittest.TestCase):
    def run_review(self, *args, prev=None, gh_err='no pull requests found for branch "x"', fetch_fail="",
                   local_branch="none"):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            for name, text in (prev or {}).items():
                (root / name).write_text(text)
            args = [a.replace("PREV", tmp) for a in args]
            stub = root / "stub"
            stub.write_text('''#!/bin/sh
name="${0##*/}"
printf '%s\\n' "$name $*" >> "$CALLS"
case "$name" in
  git) case "$1" in merge-base) echo abc123 ;; write-tree) echo tree2 ;;
    rev-parse) echo tree0 ;;
    check-ref-format) case "$2" in *[~^@:]*) exit 1 ;; esac ;;
    remote) printf 'origin\\nupstream\\nteam\\nteam/eu\\n' ;;
    show-ref) [ "$4" = "refs/heads/$LOCAL_BRANCH" ] ;;
    fetch) [ -z "$FETCH_FAIL" ] || { echo "fatal: unable to access the remote" >&2; exit 1; } ;; esac ;;
  gh) printf '%s\\n' "$GH_ERR" >&2; exit 1 ;;
  mktemp) echo "$REPORTS" ;;
  codex)
    [ "$1" != --version ] || exit 0
    while [ "$1" != -o ]; do shift; done
    echo report > "$2" ;;
  *) echo report ;;
esac
''')
            stub.chmod(0o755)
            for name in ("git", "gh", "mktemp", "codex", "copilot", "claude"):
                (root / name).symlink_to(stub)
            reports = root / "reports"
            reports.mkdir()
            calls = root / "calls"
            env = dict(os.environ, PATH=f"{root}:/usr/bin:/bin",
                       CALLS=str(calls), REPORTS=str(reports), GH_ERR=gh_err, FETCH_FAIL=fetch_fail,
                       LOCAL_BRANCH=local_branch)
            result = subprocess.run(["sh", str(SCRIPT), *args], env=env,
                                    text=True, capture_output=True)
            self.round = (reports / "round").read_text() if (reports / "round").exists() else ""
            self.focus = (reports / "focus").read_text() if (reports / "focus").exists() else ""
            return result, calls.read_text() if calls.exists() else ""

    def test_later_round_reviews_changes_since_the_last(self):
        prev = {"tree": "tree1\n", "base": "abc123\n", "round": "1\n",
                "findings.md": "F1 a.py:3 unused: dismissed, no caller\n"}
        result, calls = self.run_review("--after=PREV", prev=prev)
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(self.round, "2\n")
        self.assertEqual(calls.count("diff tree1 tree2"), 2)
        self.assertEqual(calls.count("F1 a.py:3 unused: dismissed, no caller"), 2)
        self.assertNotIn("An earlier round reviewed the whole change", calls)
        self.assertIn("Coverage gaps remain open", calls)
        self.assertNotIn("codex ", calls)
        _, calls = self.run_review("--after=PREV", "--only=codex", prev=prev)
        self.assertIn("codex exec", calls)

    def test_focus_requires_matching_snapshot_and_cannot_be_a_full_round(self):
        original = {"tree": "tree2", "base": "abc123", "round": "1"}
        result, calls = self.run_review("--only=codex", "--focus=calendar rollback", "--focus-from=PREV", prev=original)
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertIn("calendar rollback", calls)
        self.assertIn("focused follow-up", calls)
        self.assertEqual(self.focus, "calendar rollback\n")
        self.assertEqual(self.round, "focus\n")
        for args, prev, reason in (
            (("--focus=",), {}, "nonempty"),
            (("--focus=calendar",), {}, "must be used together"),
            (("--focus-from=PREV",), original, "must be used together"),
            (("--focus=calendar", "--after=PREV"), {}, "cannot be combined"),
            (("--focus=calendar", "--focus-from=PREV"), {**original, "tree": "old"}, "worktree differs"),
            (("--focus=calendar", "--focus-from=PREV"), {**original, "base": "old"}, "merge base differs"),
            (("--after=PREV",), {**original, "focus": "calendar"}, "not a whole-change"),
            (("--after=PREV",), {**original, "round": "focus"}, "not the report directory"),
        ):
            with self.subTest(args=args, prev=prev):
                result, calls = self.run_review(*args, prev=prev)
                self.assertEqual(result.returncode, 2, result.stderr)
                self.assertIn(reason, result.stderr)
                self.assertNotIn("codex exec", calls)
                if reason == "merge base differs":
                    self.assertIn("run a full round", result.stderr)
                if reason == "worktree differs":
                    self.assertIn("use a report for the current snapshot", result.stderr)
        _, calls = self.run_review("--only=codex")
        self.assertNotIn("focused follow-up", calls)

    def test_later_round_refused(self):
        ok = {"tree": "tree1", "base": "abc123", "round": "1", "findings.md": "F1 fixed\n"}
        for change, reason in (({"findings.md": ""}, "first write"), ({"round": "3"}, "three rounds"),
                               ({"round": ""}, "not the report"), ({"base": "moved"}, "merge base"),
                               ({"tree": "tree2"}, "nothing has changed")):
            with self.subTest(change=change):
                result, calls = self.run_review("--after=PREV", prev={**ok, **change})
                self.assertEqual(result.returncode, 2)
                self.assertIn(reason, result.stderr)
                self.assertEqual(result.stdout, "")
                self.assertNotIn("--model", calls)

    def test_snapshot_keeps_untracked_files_and_the_index(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root / "claude").write_text("#!/bin/sh\necho \"$2\"\n")
            (root / "claude").chmod(0o755)
            env = dict(os.environ, PATH=f"{root}:{os.environ['PATH']}", GIT_CONFIG_GLOBAL="/dev/null")
            def run(*cmd):
                return subprocess.run(cmd, cwd=root, env=env, text=True, capture_output=True, check=True).stdout
            run("git", "init", "-q", "-b", "main")
            run("git", "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "--allow-empty", "-m", "base")
            (root / "new.txt").write_text("new\n")
            first = Path(run("sh", str(SCRIPT), "--only=opus", "main").splitlines()[0])
            self.addCleanup(shutil.rmtree, first)
            self.assertIn("new.txt", run("git", "ls-tree", "--name-only", (first / "tree").read_text().strip()))
            self.assertEqual(run("git", "diff", "--cached", "--name-only"), "")
            (first / "findings.md").write_text("F1 fixed\n")
            (root / "fix.txt").write_text("fix\n")
            second = Path(run("sh", str(SCRIPT), "--after=" + str(first), "--only=opus", "main").splitlines()[0])
            self.addCleanup(shutil.rmtree, second)
            trees = [(d / "tree").read_text().strip() for d in (first, second)]
            self.assertIn("diff " + " ".join(trees), (second / "opus.md").read_text())
            self.assertEqual(run("git", "diff", "--name-only", *trees), "fix.txt\n")
            (first / "tree").write_text("0" * 40)
            gone = subprocess.run(["sh", str(SCRIPT), "--after=" + str(first), "main"], cwd=root, env=env,
                                  text=True, capture_output=True)
            self.assertEqual((gone.returncode, gone.stdout), (2, ""))
            self.assertIn("snapshot is gone", gone.stderr)

    def test_invalid_selection_stops_before_external_commands(self):
        for selection in ("", "   ", "unknown", "opus unknown", "*", "opus *"):
            with self.subTest(selection=selection):
                result, calls = self.run_review(f"--only={selection}")
                self.assertEqual(result.returncode, 2, result.stderr)
                self.assertIn("Usage:", result.stderr)
                self.assertEqual(calls, "")

    def test_duplicates_run_once(self):
        result, calls = self.run_review("--only=opus opus sonnet opus")
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(calls.count("--model opus "), 1)
        self.assertEqual(calls.count("--model sonnet "), 1)
        self.assertNotIn("codex ", calls)
        self.assertNotIn("copilot ", calls)

    def test_default_and_single_reviewer(self):
        for args, expected in (((), ("codex", "copilot", "opus", "sonnet")),
                               (("--only=copilot", "origin/develop"), ("copilot",))):
            with self.subTest(args=args):
                result, calls = self.run_review(*args)
                self.assertEqual(result.returncode, 0, result.stderr)
                self.assertEqual(len(result.stdout.splitlines()), len(expected) + 1)
                for reviewer in expected:
                    self.assertIn(f"/{reviewer}.md", result.stdout)
                if args:
                    self.assertIn("git fetch -q origin +refs/heads/develop:refs/worktree/review-branch/base", calls)
                    self.assertIn("git merge-base refs/worktree/review-branch/base HEAD", calls)


    def test_fetches_the_base_branch_from_its_remote(self):
        private = "refs/worktree/review-branch/base"
        for args, local, fetched, merge_base in (
            ((), "none", "origin refs/heads/main", private),
            (("upstream/main",), "none", "upstream refs/heads/main", private),
            (("refs/remotes/upstream/main",), "none", "upstream refs/heads/main", private),
            (("remotes/upstream/dev",), "none", "upstream refs/heads/dev", private),
            (("team/eu/main",), "none", "team/eu refs/heads/main", private),
            (("upstream/HEAD",), "none", "upstream HEAD", private),
            (("main",), "none", None, "main"),
            (("feature/x",), "none", None, "feature/x"),
            (("upstream/topic",), "upstream/topic", None, "upstream/topic"),
            (("--no-fetch", "upstream/main"), "none", None, "refs/remotes/upstream/main"),
            (("--no-fetch", "origin/main~3"), "none", None, "origin/main~3"),
        ):
            with self.subTest(args=args, local=local):
                result, calls = self.run_review("--only=opus", *args, local_branch=local)
                self.assertEqual(result.returncode, 0, result.stderr)
                fetches = [line for line in calls.splitlines() if line.startswith("git fetch")]
                if fetched:
                    remote, src = fetched.split()
                    self.assertEqual(fetches, [f"git fetch -q {remote} +{src}:{private}"])
                else:
                    self.assertEqual(fetches, [])
                self.assertIn(f"git merge-base {merge_base} HEAD", calls)
                if "--no-fetch" in args:
                    self.assertIn("not fetching", result.stderr)

    def test_revision_base_needs_no_fetch(self):
        result, calls = self.run_review("--only=opus", "origin/main~3")
        self.assertEqual(result.returncode, 2)
        self.assertIn("pass --no-fetch", result.stderr)
        self.assertNotIn("git fetch", calls)
        self.assertNotIn("--model", calls)

    def test_failed_base_fetch_stops_before_reviewing(self):
        for args in ((), ("upstream/main",)):
            with self.subTest(args=args):
                result, calls = self.run_review("--only=opus", *args, fetch_fail="1")
                self.assertEqual(result.returncode, 2)
                self.assertIn("could not fetch main from", result.stderr)
                self.assertIn("unable to access the remote", result.stderr)
                self.assertIn("--no-fetch", result.stderr)
                self.assertEqual(result.stdout, "")
                self.assertNotIn("merge-base", calls)
                self.assertNotIn("--model", calls)

    def test_pr_lookup_failure_is_not_read_as_no_pr(self):
        result, calls = self.run_review("--only=opus")
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertIn("No pull request exists for this branch yet.", calls)
        result, calls = self.run_review("--only=opus", gh_err="HTTP 401: Bad credentials")
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertNotIn("No pull request exists", calls)
        self.assertIn("could not be read", calls)
        self.assertIn("was: HTTP 401: Bad credentials", calls)
        self.assertIn("could not read the pull request", result.stderr)
        result, calls = self.run_review("--only=opus", gh_err='warning: update available\nno pull requests found for branch "x"')
        self.assertIn("No pull request exists for this branch yet.", calls)


if __name__ == "__main__":
    unittest.main()
