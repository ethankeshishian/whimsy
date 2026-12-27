# Sourced by verify.sh. All results use its ordinary run/check/retry path.
# Ports 8888/4443/9988 and Marionette 2828 use runtests.py's occupied-port
# fallback. Proxy prefs are written after startServers finalizes those ports.
# Stagger on Marionette readiness to avoid two probes choosing the same port.
# W11 noted pywebsocket's wildcard/loopback probe gap; a bind failure is red.
start_chunk() {
  chunk_name=$1; shift
  (mochitest ".surfer/verify/$chunk_name.log" "$@" < /dev/null
   echo $? > ".surfer/verify/$chunk_name.exit") &
  chunk_pids="$chunk_pids $!"
  waited=0
  while [ ! -f ".surfer/verify/$chunk_name.exit" ] &&
    ! grep -q 'Marionette is listening' ".surfer/verify/$chunk_name.log" 2>/dev/null; do
    if [ "$waited" -ge 180 ]; then
      # Do not launch a second harness while the first is still starting.
      # Waiting for completion removes the port-probe race even on slow starts.
      wait
      break
    fi
    sleep 1; waited=$((waited + 1))
  done
}

running_chunks() {
  alive=0
  for pid in $chunk_pids; do kill -0 "$pid" 2>/dev/null && alive=$((alive + 1)); done
  echo "$alive"
}

# Run each group of files in its own browser, up to $CHUNKS at a time, and
# start the next as soon as one finishes. Memory may tighten along the way, so
# every start asks for the current limit.
run_groups() { # run_groups <name prefix> <file with one group per line>
  i=1; chunk_pids=""
  while IFS= read -r paths; do
    while alive=$(running_chunks); [ "$alive" -gt 0 ]; do
      cap=1
      [ "$alive" -ge "$CHUNKS" ] ||
        cap=$(python3 "$PLAN_PY" --chunks "$CHUNKS" --running "$alive" memory) || cap=1
      [ "$alive" -ge "$cap" ] || break
      sleep 1
    done
    start_chunk "$1$i" $paths
    chunk_jobs="$chunk_jobs $1$i"
    i=$((i + 1))
  done < "$2"
  wait
}

run_parallel() {
  CHUNKS=$(python3 "$PLAN_PY" --chunks "$CHUNKS" memory) || return 1
  echo "whimsy: using $CHUNKS headless chunk(s) (memory guard, maximum 3)"
  # Save old timing data before verify.sh clears this run's logs.
  python3 "$PLAN_PY" --chunks "$CHUNKS" split --logs .surfer/verify/parallel-last/*.log > .surfer/verify/chunks.txt || return 1
  chunk_jobs=""
  run_groups whimsy-c .surfer/verify/chunks.txt

  # A timeout kills its browser. These are first attempts, not retries, so
  # running the tail cannot turn an earlier failure into a flaky pass.
  rest=$(python3 "$PLAN_PY" pending --logs .surfer/verify/whimsy-c*.log .surfer/verify/whimsy-c*.raw) || return 1
  n=1
  while [ -n "$rest" ]; do
    python3 "$PLAN_PY" --chunks "$CHUNKS" split --files "$rest" --logs .surfer/verify/parallel-last/*.log > .surfer/verify/rest.txt || return 1
    run_groups "whimsy-rest$n-" .surfer/verify/rest.txt
    left=$(python3 "$PLAN_PY" pending --logs .surfer/verify/whimsy-c*.log .surfer/verify/whimsy-c*.raw .surfer/verify/whimsy-rest*.log .surfer/verify/whimsy-rest*.raw) || return 1
    [ "$left" = "$rest" ] && break
    rest=$left; n=$((n + 1))
  done
  parallel_status=0
  if [ -n "$rest" ]; then
    echo "REASON whimsy: files never started: $rest"
    parallel_status=1
  fi
  for job in $chunk_jobs; do
    if ! check_run "$job" "$(cat ".surfer/verify/$job.exit")"; then
      retry_log "$job" "" || parallel_status=1
    fi
  done
  # vfail's text fallback and the next run's timing parser get all first
  # attempts. Raw logs remain separate, including every retry.
  cat .surfer/verify/whimsy-c*.log .surfer/verify/whimsy-rest*.log 2>/dev/null > .surfer/verify/whimsy.log
  mkdir -p .surfer/verify/parallel-last
  rm -f .surfer/verify/parallel-last/*.log
  for job in $chunk_jobs; do cp ".surfer/verify/$job.log" .surfer/verify/parallel-last/; done
  # Preserve the suite summary consumed by verify-dev's STEP line.
  passed=0; failed=0
  for job in $chunk_jobs; do
    set -- $(counts ".surfer/verify/$job.log")
    case "$1:$2" in
      *\?*) passed=?; failed=?; break ;;
      *) passed=$((passed + $1)); failed=$((failed + $2)) ;;
    esac
  done
  echo "whimsy: passed $passed, failed $failed"
  return "$parallel_status"
}
