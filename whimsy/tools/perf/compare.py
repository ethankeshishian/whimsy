#!/usr/bin/env python3
"""Print one Markdown comparison table from two bench.py JSON files.

An optional baseline.md adds historical reference rows for the two apps, using
the first comparison table in that file. Historical workloads may differ.
"""
import argparse
import json
import math
from pathlib import Path
import re

try:
    from .bench import ROWS
except ImportError:
    from bench import ROWS


def plain(text):
    return re.sub(r"[*_`]", "", text).strip()


def cell(text):
    return str(text).replace("\n", " ").replace("\r", " ").replace("|", "\\|")


def number(value):
    return isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(value)


def formatted(value):
    return (f"{value:,.3f}" if abs(value) < 1 else f"{value:,.1f}").rstrip("0").rstrip(".")


def measurement(data, key):
    summary = data.get("summary", {}).get(key, {})
    if key.startswith("memory_mb_") and summary.get("method") == "rss_sum_fallback":
        return None, "— (RSS fallback; see RSS rows)"
    value = summary.get("median")
    if not number(value):
        return None, "—"
    text = formatted(value)
    if number(summary.get("min")) and number(summary.get("max")):
        text += f" [{formatted(summary['min'])}–{formatted(summary['max'])}]"
    if "n" in summary:
        text += f" (n={summary['n']})"
    return value, text


def baseline_rows(path, a, b):
    headers, rows = None, []
    for line in path.read_text().splitlines():
        if not line.startswith("|"):
            if headers:
                break
            continue
        cells = [plain(c) for c in line.strip().strip("|").split("|")]
        if headers is None:
            if cells[0].casefold() == "metric":
                headers = cells
        elif cells and not re.fullmatch(r"[-: ]+", cells[0]):
            rows.append(cells)
    if not headers:
        raise ValueError(f"no Metric comparison table in {path}")

    def column(data):
        name = data.get("app_name") or Path(data.get("app", "")).stem
        app = next((app for app in ("whimsy", "firefox", "zen") if app in name.casefold()), None)
        off = "features off" in name.casefold()
        return next((i for i, h in enumerate(headers[1:], 1)
                     if app and app in h.casefold() and ("features off" in h.casefold()) == off), None)

    columns = [column(a), column(b)]
    known = {name.casefold() for _, name in ROWS}
    for row in rows:
        if row[0].casefold() not in known:
            continue
        values = []
        for index in columns:
            text = row[index] if index is not None and index < len(row) else "—"
            match = re.match(r"([\d,]+(?:\.\d+)?)\b", text)
            values.append((float(match[1].replace(",", "")) if match else None, text))
        yield "Historical baseline: " + row[0], values


def comparison(a, b, baseline=None):
    label_a = cell(a.get("label") or a.get("app_name") or "A")
    label_b = cell(b.get("label") or b.get("app_name") or "B")
    lines = [f"| Metric | A: {label_a} | B: {label_b} | B/A ratio |", "|---|---|---|---|"]
    rows = [(name, [measurement(a, key), measurement(b, key)]) for key, name in ROWS]
    if baseline:
        rows.extend(baseline_rows(baseline, a, b))
    for name, ((av, at), (bv, bt)) in rows:
        ratio = f"{bv / av:.3f}×" if av is not None and bv is not None and av != 0 else "—"
        lines.append(f"| {cell(name)} | {cell(at)} | {cell(bt)} | {ratio} |")
    return "\n".join(lines)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("a", type=Path, metavar="A.json")
    parser.add_argument("b", type=Path, metavar="B.json")
    parser.add_argument("baseline", nargs="?", type=Path, metavar="baseline.md")
    options = parser.parse_args()
    try:
        a, b = [json.loads(p.expanduser().read_text()) for p in (options.a, options.b)]
        if not all(isinstance(d, dict) and isinstance(d.get("summary"), dict) for d in (a, b)):
            raise ValueError("inputs must be bench.py JSON objects with a summary")
        print(comparison(a, b, options.baseline.expanduser() if options.baseline else None))
    except (OSError, ValueError) as error:
        parser.error(str(error))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
