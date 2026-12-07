# Whimsy

Whimsy is a private fork of [Zen Browser](https://github.com/zen-browser/desktop) (MPL-2.0). "Whimsy" is a working name and may change.

- The first commit imports Zen's `dev` branch at `7133db8aee16c3cdf042307e9e11071359d92851` (2026-10-27) as a single snapshot. It has no history: Zen's history is about 6 GB, which is too big to push to a new repository.
- The `upstream` remote points at Zen. Whimsy takes new Zen releases automatically (see "Automatic updates" below); `whimsy/upstream.json` records which Zen commit it is on.
- Code keeps Zen's `zen` names (prefs, files, classes) so upstream changes still apply cleanly.

## How Whimsy is built on Zen

Whimsy is an **overlay**. Zen's files are kept exactly as upstream ships them. Whimsy's code lives in Whimsy-owned paths, and `whimsy/overlay.py` re-applies the few one-line changes Whimsy needs in Zen's files. Because of that, updating to a new Zen release means replacing Zen's files and re-running the overlay. There is never a merge. See `CLAUDE.md` for the layout, the build loop and the rules.

## Features

| Feature | Where | Switch |
|---|---|---|
| GitHub PR live folders following Zen PR #16183: "My Review Requests" (off by default, as in the PR), "Review Requests" renamed "Team Review Requests" (maintainer's suggestion), "Assigned to Me" kept (dropping it was floated, not agreed). Same keys; switches off when Zen ships it | `WhimsyGithubReviews.sys.mjs` wraps Zen's provider | `whimsy.feature.github-reviews` |
| Interface zoom (Settings → Look and Feel) | `Whimsy.sys.mjs`, `whimsy-browser.css` | `whimsy.feature.ui-zoom` |
| App icon picker (12 icons, Daydream default) | `WhimsyAppIcon.sys.mjs`, `whimsy-*.patch` (native `setApplicationIcon`) | `whimsy.feature.app-icon` |
| Arc-style Ctrl+Tab (recently used order, unloaded tabs included) | prefs from `overlay.py` | `whimsy.feature.ctrl-tab` |
| Automatic updates, with an Updates panel and rollback | `whimsy/updater/`, `WhimsyUpdates.sys.mjs`, `whimsy-settings.js` | none |
| Whimsy name, bundle id and profile folder; no Zen update server | `overlay.py` overrides | none |

Hotfixes for Zen bugs live in `overlay.py` and switch themselves off once Zen changes that code: a null Fluent argument in `ZenPinnedTabManager` and a Firefox string that Zen still uses.

## Automatic updates

Zen's activity, measured over 91 days to 2026-10-27:
- About 3 commits a day on `dev`.
- A release tag every 4–8 days.
- A Firefox version update about once a week.
- Commits almost never land between 6 pm and 11 pm Pacific.

The updater follows **release tags**, which sit on `dev`, and only moves forward from `whimsy/upstream.json`.

- **Nightly (3:30 am, low priority):** waits rather than fails while `hold` is set, on battery, below 15 GB free, while the repository isn't on a clean `dev` or `main`, or while another build runs. It builds Release only when the `release` tag moved (`npm run promote`) or Zen published a newer release: the tagged commit plus that Zen release (fetched by exact commit; Zen's build-file changes are logged), the full `whimsy/verify.sh gate`, publish to Release if green, then `main` merged back into `dev`. Any failure resets the repository and logs why. A Zen release that fails twice is skipped until a newer one; a promoted commit that fails twice until the tag moves.
- **Every minute:** installs a staged build only while Whimsy is closed (never while it's open, even idle) and keeps the old app for rollback.
- **Settings → About Whimsy:** shows status, pause/resume, check now, the log, and **Roll back**. Rolling back reopens the previous app and skips the version you left.
- **After an install,** a one-time sidebar notice appears with Zen's release notes and a roll-back shortcut. Zen's own sweep animation plays too.

## Local PGO and ThinLTO builds

The overlay's common mozconfig selects C/C++ PGO plus thin LTO whenever
`$HOME/.whimsy-pgo/merged.profdata` exists and `WHIMSY_NO_OPT` is empty.
`en-US.log` in the same directory supplies optional jar ordering. Without a
profile, ordinary lane settings apply. `WHIMSY_PGO_GENERATE=1` instead selects
instrumentation, without LTO or profile use. The Apple Silicon target gets
`-mcpu=apple-m1` in both optimized modes. Zen's platform defaults cannot restore
cross-language optimization on the Mac.

After landing, run `whimsy/tools/pgo.sh` from the clean main checkout to
regenerate after a Zen version change or monthly. It queues itself through
`lock.sh`, imports the current sources, builds instrumentation, stages a packed
app without a DMG, runs Gecko's local training, merges profiles, removes its
raw/staged/temporary output, and does a normal full optimized build. There is
one objdir, `engine/obj-aarch64-apple-darwin`; do not use Gecko's automatic
`MOZ_PGO=1` driver, which creates another. No publishing or installation occurs.
See [the tooling instructions](../../whimsy/tools/README.md#train-pgo-and-enable-thinlto)
for prerequisites, phase commands, failure recovery, and fallback.

A stale compatible profile is safe but can optimize less effectively; a new
compiler's profile format can require regeneration. On this 16 GB M1, both
optimized modes default to two make/Cargo jobs and one ThinLTO backend with
two linker threads. Rust's separate release LTO is disabled too, because just
omitting `cross` does not disable it. The previous rustc peak was over 20 GB;
the new peak remains unmeasured, so keep the queue memory guard. The script
requires 12 GiB free before each full build; Cargo caches, raw profiles,
bitcode/link intermediates, and swap still need several extra GiB. It allocates
no second objdir or persistent ThinLTO cache.

Set `WHIMSY_NO_OPT=1` for a queued normal full configure/build to fall back
without deleting the profile, and retain that environment for following lane
commands in fallback mode. A mode change costs a full rebuild once; keep a
stable mode for fast `mach build faster` frontend lanes. On a failed PGO run,
mozconfig stays normal because generation is only an environment variable,
but the objdir may be instrumented/partial: retry training or finish a normal
full configure/build before shipping.

## Not done yet

- **Renaming leftovers:** wordmarks, `about-logo.svg`, `MacOSInstaller.svg` and the Linux/Flatpak metadata still say Zen.
- **CI:** Zen's GitHub Actions workflows are unchanged and point at Zen's release infrastructure.
- **Other locales:** only en-US has Whimsy's strings.
- **Waking the Mac:** to run the nightly job while the Mac sleeps, run `sudo pmset repeat wakeorpoweron MTWRFSU 03:25:00` once. Otherwise the job runs at the next wake.

## Versions

`1.24b-w3` = Zen 1.24b, third Whimsy release on it (`whimsy/version.py`, `whimsy/version.json`). Local unreleased builds show `<next>-dev` plus the commit. The app's compiled version stays Zen's; the Whimsy version and history ship in `Contents/Resources/whimsy-version.json` and appear in Settings → Updates. 1.24b-w1 is the first public release (tag `v1.24b-20261028162128`, from before versioning).

## Branches and channels

Work on `dev` and ship each change with `npm run ship` (build, quick tests, push, install here, Dev-channel publish in the background; no Zen merge, never Release). To release: run the full `sh whimsy/verify.sh` after a ship, then `npm run promote` (moves and pushes the `release` tag); the nightly builds it with any newer Zen release, runs the full gate and publishes to Release. Users pick Release or Dev in Settings → Updates. Details in CLAUDE.md and the docstring of `whimsy/updater/updater.py`.

