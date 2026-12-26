"""Pure planning and log helpers for verify.sh; never launches the harness."""
import argparse
import json
import os
from pathlib import Path
import re
import subprocess
import tomllib


def files(engine, suite):
    with (Path(engine) / suite / 'browser.toml').open('rb') as stream:
        manifest = tomllib.load(stream)
    # Fail closed if upstream introduces included manifests: silently dropping
    # their files would make a ship gate weaker than a directory run.
    if any(key.startswith('include:') for key in manifest):
        raise ValueError(f'{suite}: included manifests need explicit expansion')
    result = [f'{suite}/{key}' for key, value in manifest.items()
              if key != 'DEFAULT' and isinstance(value, dict)]
    if not result:
        raise ValueError(f'{suite}: empty manifest')
    return result


def seconds(stamp):
    value = 0.0
    for part in stamp.split(':'):
        value = value * 60 + float(part)
    return value


def timings(logs):
    result = {}
    for log in logs:
        if not Path(log).is_file():
            continue
        current = None
        for line in Path(log).read_text(errors='replace').splitlines():
            start = re.match(r'\s*([\d:.]+) TEST_START: (\S+)', line)
            end = re.match(r'\s*([\d:.]+) TEST_END: ', line)
            if start:
                current = start[2], seconds(start[1])
            elif end and current:
                result[current[0]] = max(1.0, seconds(end[1]) - current[1])
                current = None
    return result


def split(tests, n, times):
    """Contiguous minimax partition, with a median estimate for new files."""
    if not tests:
        raise ValueError('no tests')
    n = max(1, min(n, len(tests)))
    default = sorted(times.values())[len(times) // 2] if times else 1.0
    weights = [max(1.0, times.get(test, default)) for test in tests]
    low, high = max(weights), sum(weights)
    for _ in range(60):
        cap = (low + high) / 2
        groups, total = 1, 0.0
        for weight in weights:
            if total + weight > cap:
                groups, total = groups + 1, 0.0
            total += weight
        if groups > n:
            low = cap
        else:
            high = cap
    chunks, chunk, total = [], [], 0.0
    for i, (test, weight) in enumerate(zip(tests, weights)):
        if chunk and (total + weight > high + 1e-8 or
                      len(tests) - i == n - len(chunks) - 1):
            chunks.append(chunk)
            chunk, total = [], 0.0
        chunk.append(test)
        total += weight
    chunks.append(chunk)
    assert len(chunks) == n
    assert [test for chunk in chunks for test in chunk] == tests
    return chunks


def seen(logs):
    result = set()
    for log in logs:
        if not Path(log).is_file():
            continue
        for line in Path(log).read_text(errors='replace').splitlines():
            # Skip records may have no TEST_START, but still count as visited.
            match = re.search(r'TEST_START: (\S+)|TEST-SKIP \| (\S+)', line)
            if match:
                result.add(match[1] or match[2])
            if str(log).endswith('.raw'):
                try:
                    event = json.loads(line)
                except ValueError:
                    continue
                if isinstance(event, dict) and event.get('action') in ('test_start', 'test_end'):
                    result.add(event.get('test'))
    return result


def groups(count, chunks, size):
    """How many browsers to split a suite over: a test browser's heap grows
    with every file it runs, and so does the cleanup after each file (0.3 s
    at first, 6 s after 120 files). size is the average; the split balances
    time, so a group of quick files holds more."""
    return max(chunks, -(-count // size))


def memory_chunks(requested, available, pressure, running=0):
    # Reserve roughly 2 GiB per browser. Queue's critical-pressure guard still
    # owns stopping an already-running ticket; this only limits new browsers.
    if running and pressure < 2:
        # The running browsers' memory is already out of available.
        room = available is not None and available >= 2 * 2**30
        return max(1, min(requested, running + room))
    cap = 1 if pressure >= 4 or available is None or available < 2 * 2**30 else (
        2 if pressure >= 2 or available < 4 * 2**30 else 3)
    return max(1, min(requested, cap))


def available_memory():
    try:
        output = subprocess.check_output(['vm_stat'], text=True)
        page = int(re.search(r'page size of (\d+) bytes', output)[1])
        pages = sum(int(re.search(rf'{key}:\s+(\d+)', output)[1])
                    for key in ('Pages free', 'Pages inactive', 'Pages speculative'))
        return page * pages
    except (OSError, subprocess.SubprocessError, TypeError):
        return None


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--engine', default='engine')
    parser.add_argument('--chunks', type=int, default=3)
    parser.add_argument('--group-size', type=int, default=36)
    parser.add_argument('--running', type=int, default=0)
    parser.add_argument('--files', help='split these instead of the whole suite')
    parser.add_argument('--logs', nargs='*', default=[])
    parser.add_argument('command', choices=['list', 'split', 'pending', 'memory'])
    parser.add_argument('suite', nargs='?', default='zen/whimsy/tests')
    args = parser.parse_args()
    if args.command == 'memory':
        try:
            pressure = int(Path(os.environ['WHIMSY_PRESSURE_FILE']).read_text()) if os.environ.get('WHIMSY_PRESSURE_FILE') else int(subprocess.check_output(
                ['sysctl', '-n', 'kern.memorystatus_vm_pressure_level'], text=True))
        except (OSError, ValueError, subprocess.SubprocessError):
            pressure = 1
        print(memory_chunks(args.chunks, available_memory(), pressure, args.running))
        return
    tests = files(args.engine, args.suite)
    if args.command == 'split':
        tests = args.files.split() if args.files else tests
        count = groups(len(tests), args.chunks, args.group_size)
        for chunk in split(tests, count, timings(args.logs)):
            print(' '.join(chunk))
    elif args.command == 'pending':
        visited = seen(args.logs)
        print('\n'.join(test for test in tests if test not in visited))
    else:
        print('\n'.join(tests))


if __name__ == '__main__':
    main()
