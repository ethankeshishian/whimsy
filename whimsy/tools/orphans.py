"""Reap abandoned Whimsy mochitest servers, then check the harness ports."""
import os
import re
import signal
import subprocess
import sys
import time

# Match one complete mochitest path, including deleted objdirs. Never use
# the server's name alone: other checkouts and live lanes must be left alone.
MOCHITEST = re.compile(r"/(?:whimsy|whimsy-wt/[^/\s]+)/engine/obj-[^/\s]+/_tests/testing/mochitest/")
PORTS = (9988, 8888, 4443)


def select_orphans(processes):
    """Select (pid, ppid, command) rows from a ps snapshot; no side effects."""
    return [row for row in processes if row[0] > 1 and row[1] == 1 and MOCHITEST.search(row[2])]


def processes(pid=None):
    args = ["ps", "-ww", "-axo", "pid=,ppid=,command="] if pid is None else [
        "ps", "-ww", "-p", str(pid), "-o", "pid=,ppid=,command="]
    out = subprocess.run(args, capture_output=True, text=True)
    if out.returncode and not (pid is not None and out.returncode == 1 and not out.stdout.strip()):
        raise RuntimeError(f"cannot inspect processes: {out.stderr.strip()}")
    rows = []
    for line in out.stdout.splitlines():
        fields = line.strip().split(None, 2)
        if len(fields) == 3:
            rows.append((int(fields[0]), int(fields[1]), fields[2]))
    return rows


def short(command):
    command = " ".join(command.split())
    return command if len(command) <= 220 else command[:217] + "..."


def reap():
    pending = []
    for row in select_orphans(processes()):
        pid, _, command = row
        # Recheck ownership and command immediately before each signal.
        if row not in select_orphans(processes(pid)):
            continue
        try:
            os.kill(pid, signal.SIGTERM)
        except ProcessLookupError:
            continue
        print(f"test.sh: reaped orphan pid {pid}: {short(command)}", flush=True)
        pending.append(row)
    deadline = time.monotonic() + 2
    while pending:
        pending = [row for row in pending if row in select_orphans(processes(row[0]))]
        if not pending:
            break
        if time.monotonic() >= deadline:
            for row in pending:
                if row in select_orphans(processes(row[0])):
                    try:
                        os.kill(row[0], signal.SIGKILL)
                    except ProcessLookupError:
                        pass
            # Give the kernel a moment to release the killed servers' ports.
            time.sleep(0.1)
            break
        time.sleep(0.1)


def listeners():
    out = subprocess.run(["lsof", "-nP", "-a", "-iTCP:" + ",".join(map(str, PORTS)),
                          "-sTCP:LISTEN", "-Fpcn"], capture_output=True, text=True)
    if out.returncode and not (out.returncode == 1 and not out.stdout.strip() and not out.stderr.strip()):
        raise RuntimeError(f"cannot check harness ports: {out.stderr.strip()}")
    commands = {pid: command for pid, _, command in processes()}
    rows = []
    pid, command = None, "?"
    for line in out.stdout.splitlines():
        if line.startswith("p"):
            pid, command = int(line[1:]), "?"
        elif line.startswith("c"):
            command = line[1:]
        elif line.startswith("n") and pid is not None:
            rows.append((pid, commands.get(pid, command), line[1:]))
    return rows


def main():
    try:
        reap()
        busy = listeners()
        if not busy:
            return 0
        print("RESULT red")
        for pid, command, address in busy:
            print(f"REASON harness port still LISTENs at {address}: pid {pid}: {short(command)}; stop its owning run before retrying")
    except (OSError, RuntimeError) as e:
        print("RESULT red")
        print(f"REASON harness server preflight failed: {e}")
    print("PASSED 0 FAILED 0")
    return 1


if __name__ == "__main__":
    sys.exit(main())
