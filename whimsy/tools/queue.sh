#!/bin/zsh
# A first-come, first-served queue for the one engine on this Mac.
#   queue.sh run    [--low] [--name N] -- CMD ARGS...   submit, wait, stream output; exit as CMD did
#   queue.sh submit [--low] [--name N] [--dedupe] -- CMD ARGS...   print the ticket and return
#   queue.sh wait TICKET                                 stream a ticket's output; exit as it did
#   queue.sh start | stop | status | cancel TICKET | worker
# Tickets run in order (normal before --low, then by number) in one worker,
# which holds the mkdir lock that older scripts (whimsy-handoff/wave13/
# lock.sh) use, so both kinds of callers exclude each other. W24's polling
# lock let one lane wait 4.5 h while later arrivals won the dir. Inside a
# ticket ($WHIMSY_TICKET is set) `run` executes the command directly.
. "${0:A:h}/env.sh"
SELF=${0:A}
Q=$WHIMSY_QUEUE; L=$WHIMSY_LOCK
mkdir -p $Q/pending $Q/running $Q/done $Q/out

next_seq() {
  while ! mkdir $Q/seq.lock 2>/dev/null; do sleep 0.2; done
  n=$(( $(cat $Q/seq 2>/dev/null || echo 0) + 1 )); echo $n > $Q/seq
  rmdir $Q/seq.lock
  printf %06d $n
}

worker_alive() { p=$(cat $Q/worker.pid 2>/dev/null); [ -n "$p" ] && kill -0 $p 2>/dev/null; }

ensure_worker() {
  worker_alive && return 0
  nohup zsh "$SELF" worker >> $Q/worker.log 2>&1 &!
  for i in {1..20}; do worker_alive && return 0; sleep 0.25; done
  echo "queue: could not start the worker (see $Q/worker.log)" >&2; return 1
}

# A ticket that builds the engine by hand (not lane.sh or verify-dev.sh,
# which record what they build): the engine's recorded source state
# (buildstate.py) is unknown from then on, so the next lane builds in full.
hand_build() {
  case ${1:t} in lane.sh|verify-dev.sh) return 1;; esac
  [[ " $* " =~ '[ /](mach build|mach build-backend|surfer build|npm run build)[ :]' ]]
}

submit() {
  prio=1; name=job; dedupe=0
  while [ $# -gt 0 ]; do
    case $1 in
      --low) prio=2; shift;;
      --name) name=${2//[^A-Za-z0-9_.-]/_}; shift 2;;
      --dedupe) dedupe=1; shift;;
      --) shift; break;;
      *) break;;
    esac
  done
  [ $# -gt 0 ] || { echo "queue: no command" >&2; return 2; }
  if [ $dedupe = 1 ]; then
    for j in $Q/pending/*-$name.job(N); do echo ${${j:t}%.job}; return 0; done
  fi
  t=$prio-$(next_seq)-$name
  job=$Q/pending/$t.job
  {
    echo "# whimsy queue ticket $t, submitted $(date '+%F %T')"
    echo "cd ${(q)PWD} || exit 2"
    env | grep '^WHIMSY_' | sed 's/^/export /; s/=\(.*\)$/=\x27\1\x27/' | grep -v WHIMSY_TICKET
    echo "export WHIMSY_TICKET=$t"
    echo "export PATH=${(q)PATH}"
    hand_build "$@" && echo "python3 ${(q)WHIMSY_TOOLS}/buildstate.py invalidate --by ${(q):-ticket $t} >/dev/null 2>&1"
    echo "exec ${(q)@}"
  } > $job.tmp && mv $job.tmp $job
  date +%s > $Q/out/$t.submitted
  ensure_worker || return 1
  echo $t
}

wait_for() {
  t=$1; out=$Q/out/$t.out; pos=0
  while [ ! -f $Q/out/$t.exit ]; do
    [ -f $Q/pending/$t.job ] || [ -f $Q/running/$t.job ] || { [ -f $Q/out/$t.exit ] || { echo "queue: ticket $t vanished" >&2; return 1; }; }
    if [ -f $out ]; then size=$(stat -f %z $out); [ $size -gt $pos ] && { tail -c +$((pos+1)) $out | head -c $((size-pos)); pos=$size; }; fi
    sleep 2
  done
  if [ -f $out ]; then size=$(stat -f %z $out); [ $size -gt $pos ] && tail -c +$((pos+1)) $out; fi
  return $(cat $Q/out/$t.exit)
}

# Another process may use the engine without the queue: wave13/lock.sh (an
# mkdir on the same dir with its pid inside), or a build, test, verify or
# ship someone started by hand. The worker waits while the lock dir exists
# and its pid is alive, and never breaks a dead holder's lock while any
# engine process is still running (a killed lock.sh can leave its mach or
# verify.sh alive).
# The pattern is anchored to the start of the command line: the program, or
# an interpreter (python, node, a shell) and its flags, then the tool. So a
# process that only mentions the words, such as a shell running a commit
# whose message says "mach build", never counts as engine work.
# WHIMSY_ENGINE_BUSY overrides the pattern, so the tools' tests can run a
# private queue while the real engine is building.
ENGINE_WORK='^([^ ]*/)?(([Pp]ython[0-9.]*|node|zsh|bash|sh)( -[^ ]+)* +([^ ]*/)?)?(mach (build|test|mochitest|package|lint)|whimsy/verify\.sh|surfer build|updater\.py (ship|nightly|publish))'
engine_busy() { pgrep -f "${WHIMSY_ENGINE_BUSY:-$ENGINE_WORK}" >/dev/null 2>&1; }
take_lock() {
  while :; do
    if mkdir $L 2>/dev/null; then
      if engine_busy; then rmdir $L 2>/dev/null; sleep 5; continue; fi
      break
    fi
    holder=$(cat $L/pid 2>/dev/null)
    if [ -n "$holder" ] && ! kill -0 $holder 2>/dev/null && ! engine_busy; then
      echo "lock: holder $holder is gone and no engine process runs; taking over $(date '+%F %T')"
      rm -rf $L; continue
    fi
    sleep 2
  done
  echo $$ > $L/pid
}
drop_lock() { [ "$(cat $L/pid 2>/dev/null)" = "$$" ] && rm -rf $L; }

# Memory. A release build's one gkrust rustc (codegen-units=1, cross LTO)
# peaks above 20 GB; on this 16 GB Mac, with other work running, that ran
# the compressor and swap dry at 02:58 on 11-30, WindowServer stopped
# checking in, and the kernel watchdog panicked the Mac. So a ticket waits
# to start while memory pressure is critical (level 4), and a ticket that
# keeps it critical for WHIMSY_MEM_CRITICAL_SECS is stopped, its whole
# process tree, before the Mac hangs. WHIMSY_PRESSURE_FILE stands in for
# the sysctl in the tools' tests.
pressure() {
  if [ -n "${WHIMSY_PRESSURE_FILE:-}" ]; then cat $WHIMSY_PRESSURE_FILE 2>/dev/null || echo 1
  else sysctl -n kern.memorystatus_vm_pressure_level 2>/dev/null || echo 1; fi
}
descendants() { local c; for c in $(pgrep -P $1); do descendants $c; echo $c; done; }
kill_tree() {
  # Collect the tree first: a killed parent's children move to launchd.
  local pids="$2 $(descendants $2)"
  kill -$1 ${=pids} 2>/dev/null
}
guard_memory() {
  local pid=$1 t=$2 poll=${WHIMSY_MEM_POLL:-5} limit=${WHIMSY_MEM_CRITICAL_SECS:-30} since=
  while kill -0 $pid 2>/dev/null; do
    if disk_below ${WHIMSY_DISK_FLOOR_GB:-6}; then
      echo "queue: stopped $t: only $(free_gb) GB of disk left (macOS would start purging hard and starve the Mac). Free space, then run it again." >> $Q/out/$t.out
      echo "disk under ${WHIMSY_DISK_FLOOR_GB:-6} GB" > $Q/out/$t.stopped
      echo "stop $t: disk under ${WHIMSY_DISK_FLOOR_GB:-6} GB $(date '+%F %T')"
      kill_tree TERM $pid; sleep 10; kill_tree KILL $pid
      return
    fi
    if [ "$(pressure)" = 4 ]; then
      : ${since:=$(date +%s)}
      if [ $(( $(date +%s) - since )) -ge $limit ]; then
        echo "queue: stopped $t: memory pressure stayed critical for ${limit} s (the Mac would hang). Close some apps or wait for other work to finish, then run it again." >> $Q/out/$t.out
        echo "critical memory pressure for ${limit} s" > $Q/out/$t.stopped
        echo "stop $t: memory pressure critical for ${limit} s $(date '+%F %T')"
        kill_tree TERM $pid; sleep 10; kill_tree KILL $pid
        return
      fi
    else
      since=
    fi
    sleep $poll
  done
}
wait_for_memory() {
  [ "$(pressure)" = 4 ] || return 0
  echo "wait $1: memory pressure is critical $(date '+%F %T')"
  while [ "$(pressure)" = 4 ]; do sleep ${WHIMSY_MEM_POLL:-5}; done
  echo "memory pressure eased $(date '+%F %T')"
}

# Disk. macOS's purge daemon (CacheDelete's `deleted`) goes to critical
# urgency when the data volume runs low. On 12-10/11, at 96-99% full, it ran
# at 350% CPU for 20 hours retrying hundreds of stale app registrations,
# swap filled, load passed 140, and every verify timed out in different
# files. So a ticket waits to start while free space is under
# WHIMSY_DISK_MIN_GB (after pruning Whimsy's own old run folders), and a
# running ticket that drives it under WHIMSY_DISK_FLOOR_GB is stopped.
# WHIMSY_FREE_FILE stands in for df in the tools' tests.
free_gb() {
  if [ -n "${WHIMSY_FREE_FILE:-}" ]; then cat $WHIMSY_FREE_FILE 2>/dev/null || echo 999
  else df -g ${WHIMSY_DISK_VOLUME:-/System/Volumes/Data} 2>/dev/null | awk 'NR==2{print $4}'; fi
}
disk_below() { [ "$(free_gb)" -lt $1 ]; }
prune_runs() {
  # Run folders (lanes and verifies) older than WHIMSY_RUNS_KEEP_DAYS go;
  # the newest folder of each lane always stays.
  local lane d
  for lane in $WHIMSY_RUNS/*(N/); do
    ls -td $lane/2*(N/) | tail -n +2 | while read -r d; do
      [ -n "$(find $d -maxdepth 0 -mtime +${WHIMSY_RUNS_KEEP_DAYS:-14})" ] && rm -rf $d
    done
  done
}
wait_for_disk() {
  local min=${WHIMSY_DISK_MIN_GB:-15}
  disk_below $min || { rm -f $Q/disk-low; return 0; }
  prune_runs
  disk_below $min || return 0
  echo "wait $1: only $(free_gb) GB free, tickets need ${min} GB $(date '+%F %T')"
  echo "only $(free_gb) GB free; tickets wait for ${min} GB. Free space on the Mac (Whimsy's own old runs are already pruned)." > $Q/disk-low
  while disk_below $min; do sleep ${WHIMSY_DISK_POLL:-60}; done
  rm -f $Q/disk-low
  echo "disk space recovered $(date '+%F %T')"
}

# One worker at a time. On 12-11 three were alive (11, 6, and 0 days old):
# two picked the same pending ticket, the loser's mv failed, its zsh exited
# 127, and that overwrote the winner's real exit code. So a worker exits if
# another live one owns worker.pid, checks again before every ticket, and a
# ticket belongs to whoever's mv into running/ succeeds.
other_worker() { local p=$(cat $Q/worker.pid 2>/dev/null); [ -n "$p" ] && [ "$p" != $$ ] && kill -0 $p 2>/dev/null; }
script_stamp() { stat -f %m:%i:%z "$SELF" 2>/dev/null; }
drop_pid() { [ "$(cat $Q/worker.pid 2>/dev/null)" = "$$" ] && rm -f $Q/worker.pid; }

worker() {
  other_worker && { echo "worker $$: worker $(cat $Q/worker.pid) already runs; exiting"; exit 0; }
  echo $$ > $Q/worker.pid
  local stamp=$(script_stamp) new
  child= guard=
  cleanup() { [ -n "$child" ] && kill -TERM $child 2>/dev/null; [ -n "$guard" ] && kill $guard 2>/dev/null; drop_lock; drop_pid; exit 143; }
  trap cleanup INT TERM
  echo "worker $$ started $(date '+%F %T')"
  while :; do
    [ -f $Q/stop ] && { rm -f $Q/stop; echo "worker $$ stopping"; drop_pid; exit 0; }
    other_worker && { echo "worker $$: worker $(cat $Q/worker.pid) owns the queue; exiting"; exit 0; }
    # zsh keeps the functions it started with. A worker from 11-30 ran
    # tickets until 12-24 without the memory and disk guards added after it
    # started. So between tickets a worker restarts itself (same pid) when
    # this script has changed, unless the new one doesn't parse.
    new=$(script_stamp)
    if [ -n "$new" ] && [ "$new" != "$stamp" ]; then
      stamp=$new
      if zsh -n "$SELF" 2>/dev/null; then echo "worker $$: queue.sh changed; restarting $(date '+%F %T')"; exec zsh "$SELF" worker; fi
    fi
    job=$(ls $Q/pending 2>/dev/null | sort | head -1)
    [ -n "$job" ] || { sleep 3; continue; }
    t=${job%.job}
    wait_for_memory $t
    wait_for_disk $t
    take_lock
    mv $Q/pending/$job $Q/running/$job 2>/dev/null || { drop_lock; continue; }
    date +%s > $Q/out/$t.started
    echo "run $t $(date '+%F %T')"
    zsh $Q/running/$job > $Q/out/$t.out 2>&1 &
    child=$!
    guard_memory $child $t &
    guard=$!
    wait $child; rc=$?
    child=
    kill $guard 2>/dev/null; wait $guard 2>/dev/null
    # A stopped ticket failed, whatever its command made of the signal.
    [ -f $Q/out/$t.stopped ] && [ $rc = 0 ] && rc=137
    echo $rc > $Q/out/$t.exit.tmp && mv $Q/out/$t.exit.tmp $Q/out/$t.exit
    date +%s > $Q/out/$t.finished
    mv $Q/running/$job $Q/done/$job
    drop_lock
    echo "done $t exit $rc $(date '+%F %T')"
    # Take turns: a script still using wave13/lock.sh polls every 15 s, so
    # give it that long to win the lock before the next ticket tries.
    sleep ${WHIMSY_QUEUE_YIELD:-16}
    # Keep the newest 200 finished tickets.
    ls -t $Q/done | tail -n +201 | while read -r old; do rm -f $Q/done/$old $Q/out/${old%.job}.*; done
  done
}

status() {
  [ -f $Q/disk-low ] && echo "disk: $(cat $Q/disk-low)"
  echo "worker: $(worker_alive && echo "running (pid $(cat $Q/worker.pid))" || echo stopped)"
  if [ -d $L ]; then echo "engine lock: held by pid $(cat $L/pid 2>/dev/null) ($(ps -p $(cat $L/pid 2>/dev/null) -o etime= 2>/dev/null | tr -d ' ') elapsed)"; else echo "engine lock: free"; fi
  for j in $Q/running/*.job(N); do t=${${j:t}%.job}; echo "running: $t since $(date -r $(cat $Q/out/$t.started) '+%T')"; done
  for j in $Q/pending/*.job(N); do t=${${j:t}%.job}; echo "pending: $t (submitted $(date -r $(cat $Q/out/$t.submitted) '+%T'))"; done
  ls $Q/done 2>/dev/null | sort | tail -8 | while read -r j; do t=${j%.job}; s=$(cat $Q/out/$t.started 2>/dev/null); f=$(cat $Q/out/$t.finished 2>/dev/null); echo "done: $t exit $(cat $Q/out/$t.exit 2>/dev/null)$( [ -f $Q/out/$t.stopped ] && echo " (stopped: $(cat $Q/out/$t.stopped))") in $(( ${f:-0} - ${s:-0} ))s, waited $(( ${s:-0} - $(cat $Q/out/$t.submitted 2>/dev/null || echo ${s:-0}) ))s"; done
}

case ${1:-} in
  submit) shift; submit "$@";;
  wait) wait_for $2;;
  run)
    shift
    if [ -n "${WHIMSY_TICKET:-}" ]; then
      while [ $# -gt 0 ]; do case $1 in --low|--dedupe) shift;; --name) shift 2;; --) shift; break;; *) break;; esac; done
      exec "$@"
    fi
    t=$(submit "$@") || exit 1
    echo "queue: ticket $t $( [ -n "$(ls $Q/running 2>/dev/null)" ] && echo "(engine busy; waiting)" )" >&2
    wait_for $t;;
  start) ensure_worker && echo "worker pid $(cat $Q/worker.pid)";;
  stop) touch $Q/stop; echo "worker stops after the current ticket";;
  status) status;;
  cancel) rm -f $Q/pending/$2.job && echo "cancelled $2";;
  worker) worker;;
  *) sed -n '2,12p' "$SELF"; exit 2;;
esac
