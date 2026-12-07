#!/bin/zsh
# Train C/C++ PGO and rebuild the ONE shared objdir with PGO + ThinLTO.
# No MOZ_PGO=1: mach's automatic PGO flow creates a second objdir.
set -eu
set -o pipefail
. "${0:A:h}/env.sh"

case ${1:-} in
  --help|-h)
    echo 'Usage: whimsy/tools/pgo.sh (queues two full builds and local PGO training)'
    echo 'Run the landed script from the clean main checkout.'
    exit 0;;
  '') ;;
  *) echo 'pgo: no arguments accepted (see --help)' >&2; exit 2;;
esac
if [ -z "${WHIMSY_TICKET:-}" ]; then
  exec "$WHIMSY_TOOLS/lock.sh" "${0:A}"
fi

fail() { echo "pgo: $1" >&2; exit 1; }
[ "$(uname -s):$(uname -m)" = Darwin:arm64 ] || fail 'requires the native Apple Silicon Mac'
[ "$WHIMSY_OBJDIR" = obj-aarch64-apple-darwin ] || fail 'only the shared objdir is supported'
[ -z "${WHIMSY_NO_OPT:-}" ] || fail 'unset WHIMSY_NO_OPT before training'
engine="$WHIMSY_MAIN/engine"
obj="$engine/obj-aarch64-apple-darwin"
[ -f "$engine/mach" ] || fail 'main engine is missing'
# Do not accidentally run a worktree overlay against a different main checkout.
[ "${0:A:h:h:h}" = "${WHIMSY_MAIN:A}" ] || fail 'run the landed script from WHIMSY_MAIN'
cd "$WHIMSY_MAIN"
[ -z "$(git status --porcelain --untracked-files=no)" ] || fail 'main checkout has tracked changes'
source_commit=$(git rev-parse HEAD)
python3 whimsy/overlay.py check

export LLVM_PROFDATA="$HOME/.mozbuild/clang/bin/llvm-profdata"
[ -x "$LLVM_PROFDATA" ] || fail 'bootstrap clang/llvm-profdata is missing'
export CARGO_BUILD_JOBS=4
# Prevent inherited automation options from entering mach's two-objdir flow.
unset MOZ_PGO MOZ_PROFILE_GENERATE MOZ_PROFILE_USE MOZ_LTO WHIMSY_PGO_GENERATE
unset UPLOAD_PATH UPLOAD_DIR MOZ_AUTOMATION

check_disk() {
  local free_kib
  free_kib=$(df -Pk "$engine" | awk 'NR == 2 {print $4}')
  [ "$free_kib" -ge 12582912 ] || fail 'need at least 12 GiB free before each full build'
}
check_disk
store="$HOME/.whimsy-pgo"
mkdir -p "$store"
state=$(mktemp -d "$store/.training.XXXXXX")
training=''
stage=''
cleanup() {
  local rc=$?
  trap - EXIT HUP INT TERM
  [ -z "$training" ] || rm -rf -- "$training"
  [ -z "$stage" ] || rm -rf -- "$stage"
  rm -rf -- "$state"
  if [ "$rc" -ne 0 ]; then
    echo 'pgo: stopped; normal mozconfig is unchanged. The objdir may still be instrumented.' >&2
    echo 'pgo: retry pgo.sh, or run a normal full configure/build through lock.sh before shipping.' >&2
  fi
  exit "$rc"
}
trap cleanup EXIT
trap 'exit 129' HUP
trap 'exit 130' INT
trap 'exit 143' TERM

# Import this checkout's sources, rather than training a previous lane's engine.
python3 whimsy/precheck.py
npm run import
[ -z "$(git status --porcelain --untracked-files=no)" ] || fail 'import changed tracked files'
# Surfer owns engine/mozconfig. Generate it normally; the mode is evaluated
# later from each mach command's environment, never written into that file.
SURFER_MOZCONFIG_ONLY=1 npx surfer build
[ -f "$engine/mozconfig" ] || fail 'Surfer did not generate engine/mozconfig'
export MOZCONFIG="$engine/mozconfig"
export MOZ_OBJDIR="$obj"
cd "$engine"
# A custom mozconfig's mk_add_options MOZ_OBJDIR takes precedence over the
# environment. Refuse it BEFORE any configure/build can allocate an objdir.
WHIMSY_PGO_GENERATE=1 ./mach python -c '
import os
from pathlib import Path
from mozbuild.base import MozbuildObject
assert Path(MozbuildObject.from_environment().topobjdir).resolve() == Path(os.environ["MOZ_OBJDIR"]).resolve(), "pgo: custom mozconfig selects another objdir"
'
python3 "$WHIMSY_MAIN/whimsy/tools/buildstate.py" invalidate --by pgo.sh
echo 'pgo: instrumenting the shared objdir (two build/Cargo jobs, no LTO)'
WHIMSY_PGO_GENERATE=1 ./mach configure
WHIMSY_PGO_GENERATE=1 ./mach build -j6
# stage-package produces packed omni.ja files (needed for the jarlog), but
# avoids package's DMG, archive, and extra packaging output on this small disk.
# Resolve the actual stage directory from Gecko, rather than guessing branding.
WHIMSY_PGO_GENERATE=1 PGO_STAGE_PATH="$state/stage-path" ./mach python -c '
import os
from pathlib import Path
from mozbuild.base import MozbuildObject
b = MozbuildObject.from_environment()
assert Path(b.topobjdir).resolve() == Path(os.environ["MOZ_OBJDIR"]).resolve()
stage = Path(b.distdir) / b.substs["MOZ_APP_NAME"]
assert stage.parent.resolve() == (Path(b.topobjdir) / "dist").resolve()
assert stage.name not in ("", ".", "..", "bin")
Path(os.environ["PGO_STAGE_PATH"]).write_text(str(stage))
'
stage=$(cat "$state/stage-path")
# This is generated package staging, not dist/bin or an installed app.
WHIMSY_PGO_GENERATE=1 ./mach build stage-package -j6

# profileserver writes/removes *.profraw in its cwd. Stay inside the sole
# objdir so MozbuildObject discovers it, and isolate only this run's output.
training=$(mktemp -d "$obj/whimsy-pgo.XXXXXX")
cd "$training"
# Omit LLVM_PROFDATA just for training to defer its automatic, uncapped merge.
# The explicit merge below uses the very same bootstrap tool with two threads.
env -u LLVM_PROFDATA WHIMSY_PGO_GENERATE=1 JARLOG_FILE="$training/en-US.log" \
  "$engine/mach" python "$engine/build/pgo/profileserver.py"
raw=("$training"/*.profraw(N))
[ "${#raw}" -gt 0 ] || fail 'training produced no raw profiles'
[ -s "$training/en-US.log" ] || fail 'training produced no jarlog'
"$LLVM_PROFDATA" merge --num-threads=2 -o "$state/merged.profdata" "${raw[@]}"
[ -s "$state/merged.profdata" ] || fail 'llvm-profdata produced an empty profile'
# Keep the previous profile until training and merging have both succeeded.
cp "$training/en-US.log" "$state/en-US.log"
mv -f "$state/en-US.log" "$store/en-US.log"
mv -f "$state/merged.profdata" "$store/merged.profdata"
cd "$engine"
rm -rf -- "$training" "$stage"
training=''
stage=''
check_disk
echo 'pgo: rebuilding the same objdir with C/C++ PGO and ThinLTO'
# Explicit configure is necessary: changing an env var or replacing a profile
# is not a timestamp change to engine/mozconfig.
./mach configure
./mach build -j6
cd "$WHIMSY_MAIN"
[ "$(git rev-parse HEAD)" = "$source_commit" ] || fail 'source commit changed during training'
[ -z "$(git status --porcelain --untracked-files=no)" ] || fail 'tracked sources changed during training'
python3 whimsy/tools/buildstate.py record "$source_commit" --kind full --by pgo.sh
echo 'pgo: optimized build complete; profile saved in ~/.whimsy-pgo'
