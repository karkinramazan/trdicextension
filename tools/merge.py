#!/usr/bin/env python3
"""Merge work/accepted.jsonl into src/bg/data/entr/*.json with backup & schema check."""
import json
import shutil
from datetime import datetime
from pathlib import Path

from check_schema import main as check_schema_main

ROOT = Path(__file__).resolve().parent.parent
ENTR_DIR = ROOT / "src" / "bg" / "data" / "entr"
ACCEPTED_PATH = ROOT / "work" / "accepted.jsonl"
BACKUP_DIR = ROOT / "work" / "backup" / f"merge_{datetime.now().strftime('%Y%m%d_%H%M%S')}"


def main() -> int:
    if not ACCEPTED_PATH.exists():
        print(f"No accepted file at {ACCEPTED_PATH}")
        return 1

    by_shard: dict[str, list[dict]] = {}
    with ACCEPTED_PATH.open("r", encoding="utf-8") as af:
        for line in af:
            if not line.strip():
                continue
            row = json.loads(line)
            by_shard.setdefault(row["shard"], []).append(row)

    BACKUP_DIR.mkdir(parents=True, exist_ok=True)
    changed_entries = 0
    added_examples = 0

    for shard_name, items in sorted(by_shard.items()):
        shard_path = ENTR_DIR / shard_name
        shutil.copy2(shard_path, BACKUP_DIR / shard_name)
        data = json.loads(shard_path.read_text(encoding="utf-8"))

        for item in items:
            entry = data.get(item["w"])
            if not entry:
                continue
            existing = entry.get("e", [])
            seen = {p[0].strip().lower() for p in existing if isinstance(p, list) and p}
            added_here = 0
            for pair in item["e"]:
                if len(existing) >= 4:
                    break
                key = pair[0].strip().lower()
                if key not in seen:
                    existing.append(pair)
                    seen.add(key)
                    added_here += 1
            if added_here:
                entry["e"] = existing
                changed_entries += 1
                added_examples += added_here

        shard_path.write_text(
            json.dumps(data, ensure_ascii=False, separators=(",", ":")),
            encoding="utf-8",
        )

    if check_schema_main() != 0:
        for b in BACKUP_DIR.glob("*.json"):
            shutil.copy2(b, ENTR_DIR / b.name)
        print("Schema check failed! Restored from backup.")
        return 1

    print(f"Merge complete: changed_entries={changed_entries}, added_examples={added_examples}, backup={BACKUP_DIR}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
