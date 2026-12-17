#!/bin/sh
# Compatibility entry point: verify.sh owns the tests, retries, and ship gate.
# sh whimsy/verify-parallel.sh [all|quick|gate|--list] [chunks]
MODE=all
for arg in "$@"; do
  case "$arg" in
    all|quick|gate|--list) MODE=$arg ;;
    *[!0-9]*|'') echo "invalid argument: $arg" >&2; exit 2 ;;
    *) WHIMSY_VERIFY_CHUNKS=$arg; export WHIMSY_VERIFY_CHUNKS ;;
  esac
done
exec sh "$(dirname "$0")/verify.sh" "$MODE"
