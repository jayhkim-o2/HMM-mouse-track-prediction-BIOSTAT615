"""Turn the Google Sheet (downloaded as CSV) into data/real/visits.json (SPEC Section 10).

Usage (from the repo root):
    python python/export_visits.py path/to/sheet.csv            # Windows: py python/...
    python python/export_visits.py sheet.csv --out data/real/visits.json --keep-demo

What it does:
  - groups rows by visit_id and joins the json_chunk parts in order (part 1..n_parts);
  - drops visits with missing parts, JSON that does not parse, the wrong project code or an
    unknown schema version;
  - drops `demo` visits (unless --keep-demo) and visits whose pid is not P1..P9;
  - writes a JSON list of visits, which the dashboard opens with its file picker and which
    sim/evaluate.mjs scores if it is saved as data/real/visits.json.
Only the standard library is used. data/real/ is in .gitignore: real data is never committed.
"""

import argparse
import csv
import json
import re
import sys
from collections import defaultdict
from pathlib import Path

PROJECT_CODE = "BIOSTAT615-SMIP"
KNOWN_SCHEMA_VERSIONS = {1}

# Sheet cells hold up to 50,000 characters; Python's csv module refuses fields over 128 KB by
# default, which is fine here, but raise it anyway in case a cell was edited by hand.
csv.field_size_limit(10_000_000)


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("csv_path")
    ap.add_argument("--out", default="data/real/visits.json")
    ap.add_argument("--keep-demo", action="store_true", help="keep visits recorded with ?demo=1")
    args = ap.parse_args()

    parts = defaultdict(dict)
    with open(args.csv_path, newline="", encoding="utf-8") as f:
        for row in csv.DictReader(f):
            try:
                parts[row["visit_id"]][int(row["part"])] = (int(row["n_parts"]), row["json_chunk"])
            except (KeyError, ValueError):
                continue

    visits, dropped = [], defaultdict(int)
    for vid, ps in parts.items():
        n = next(iter(ps.values()))[0]
        if sorted(ps) != list(range(1, n + 1)):
            dropped["missing parts"] += 1
            continue
        try:
            visit = json.loads("".join(ps[i][1] for i in range(1, n + 1)))
        except json.JSONDecodeError:
            dropped["JSON does not parse"] += 1
            continue
        if visit.get("project_code") != PROJECT_CODE or visit.get("schema_version") not in KNOWN_SCHEMA_VERSIONS:
            dropped["wrong project code or schema"] += 1
            continue
        if visit.get("mode") == "demo" and not args.keep_demo:
            dropped["demo visit"] += 1
            continue
        if not re.fullmatch(r"P[1-9]", visit.get("pid") or ""):
            dropped["no valid participant code"] += 1
            continue
        visits.append(visit)

    visits.sort(key=lambda v: v.get("started_at") or "")
    out = Path(args.out)
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(visits))
    print(f"Wrote {len(visits)} visits to {out}")
    for reason, k in sorted(dropped.items()):
        print(f"  dropped {k}: {reason}")
    if not visits:
        sys.exit(1)


if __name__ == "__main__":
    main()
