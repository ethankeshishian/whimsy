"""Why dev's HEAD can't ship yet, or nothing when it can (whimsy/tools/ship.sh).

    python3 whimsy/tools/shipgate.py [repo]

HEAD needs a green full verify (all or gate) of its own clean build. A commit
that only adds release notes can use its ancestor's: the ship builds HEAD and
runs every Whimsy test on it, the changelog's included, before publishing.
ship.sh also checks that the notes are well formed and that the packaged file
is exactly what generate_changelog.py writes from them.
From 12-16 to 12-24, 4 of 19 full verifies (4.1 h) ran only because these two
files had changed. `npm run promote` still needs a full verify of the exact commit.
"""
import json
import subprocess
import sys
from pathlib import Path

NOTES = {"whimsy/changelog.json", "src/zen/whimsy/content/whimsy-changelog.json"}
# How far back to look for the verified commit the notes were added to.
DEPTH = 10


def git(repo, *args):
    return subprocess.run(["git", "-C", str(repo), *args], check=True, capture_output=True, text=True).stdout


def only_notes(repo, old, new):
    """Whether old..new only edits the text of the notes: no file added,
    deleted, or renamed, nor turned into a link or an executable."""
    for line in git(repo, "diff", "--raw", "--no-renames", old, new).splitlines():
        info, path = line.split("\t", 1)
        old_mode, new_mode, *_, status = info.lstrip(":").split()
        if path not in NOTES or (old_mode, new_mode, status) != ("100644", "100644", "M"):
            return False
    return True


def problem(entry, sha):
    """Why this commit's recorded verify isn't a green full one, or None."""
    if not entry:
        return "no verify run is recorded for dev's HEAD"
    if entry.get("mode") not in ("all", "gate"):
        return f"dev's HEAD was last verified in `{entry.get('mode')}` mode, not a full one"
    if entry.get("status") != 0:
        return "dev's HEAD's last full verify failed"
    if entry.get("dirty") or entry.get("build_dirty"):
        return "dev's HEAD was verified with uncommitted changes"
    if entry.get("built_commit") != sha:
        return f"the verified build was of {str(entry.get('built_commit'))[:12]}, not dev's HEAD"
    return None


def check(repo):
    """(the green commit HEAD ships on, None) or (None, why it can't ship)."""
    try:
        records = json.loads((Path(repo) / ".surfer/verify/verified.json").read_text())
    except (OSError, ValueError):
        records = {}
    head, *older = git(repo, "rev-list", "--first-parent", f"--max-count={DEPTH + 1}", "HEAD").split()
    why = problem(records.get(head), head)
    if not why:
        return head, None
    # A recorded failure of HEAD itself is never excused.
    if records.get(head, {}).get("status"):
        return None, why
    for sha in older:
        if not only_notes(repo, sha, head):
            break
        if not problem(records.get(sha), sha):
            return sha, None
    return None, why


if __name__ == "__main__":
    green, why = check(sys.argv[1] if len(sys.argv) > 1 else ".")
    print(why or green)
    sys.exit(1 if why else 0)
