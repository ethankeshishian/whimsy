#!/bin/zsh
# Ship dev only when the full verify of exactly this commit is green.
#   whimsy/tools/ship.sh            # npm run ship, as a queue ticket, after the checks
#   whimsy/tools/ship.sh --check    # the checks alone
# W24 shipped 15f6b3cc after a green full verify of an older commit
# (c9ba338b); the landing in between was never verified and the ship's own
# quick verify found two real failures. This refuses to ship unless:
#   - the main checkout is on dev and clean,
#   - no .surfer/verify/red-dev marker (the last verify-dev run was green),
#   - .surfer/verify/verified.json has a green full run (all or gate) of
#     dev's HEAD, built from that same commit (what npm run promote needs),
#     or of an ancestor when only release notes changed since (shipgate.py).
# Otherwise it says which, and how to get there (npm run verify:dev).
. "${0:A:h}/env.sh"
R=$WHIMSY_MAIN
cd $R || exit 2
check=0; [ "$1" = --check ] && check=1
fail() { echo "ship: refused: $1"; echo "ship: run \`npm run verify:dev\` (a queue ticket) and ship when it is green."; exit 1; }
[ "$(git rev-parse --abbrev-ref HEAD)" = dev ] || fail "main checkout is on $(git rev-parse --abbrev-ref HEAD), not dev"
[ -z "$(git status --porcelain --untracked-files=no)" ] || fail "main checkout has uncommitted changes"
[ -f .surfer/verify/red-dev ] && fail "dev's last full verify was red: $(head -1 .surfer/verify/red-dev)"
green=$(python3 whimsy/tools/shipgate.py) || fail "${green:-the ship gate itself failed}"
# publish.py refuses a Dev build without a reviewed changelog group named for
# its exact version, but only after the 2-hour build; refuse before it instead.
# (12-11: a group named dev.1833 met a build numbered dev.1850.)
notes=$(python3 -c 'import sys; sys.path.insert(0, "whimsy"); import generate_changelog, version; print(generate_changelog.missing(version.describe(".")["version"], ".") or "")') || notes="the changelog can't be read (error above)"
[ -z "$notes" ] || { echo "ship: refused: $notes (the version counts commits, so name the group for the commit that adds it)"; exit 1; }
sha=$(git rev-parse HEAD)
if [ "$green" = "$sha" ]; then echo "ship: dev ${sha:0:8} has a green full verify of its own build"
else echo "ship: dev ${sha:0:8} only adds release notes to ${green:0:8}, which has a green full verify"; fi
[ $check = 1 ] && exit 0
exec $WHIMSY_TOOLS/queue.sh run --name ship -- npm run ship
