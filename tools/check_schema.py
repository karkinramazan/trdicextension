#!/usr/bin/env python3
"""Validate schema of all offline dictionary shards in src/bg/data/entr/."""
import json
import sys
from pathlib import Path

ENTR_DIR = Path(__file__).resolve().parent.parent / "src" / "bg" / "data" / "entr"


def main() -> int:
    errors = []
    files = sorted(ENTR_DIR.glob("*.json"))
    if not files:
        print(f"ERROR: No shard JSON files found in {ENTR_DIR}", file=sys.stderr)
        return 1

    total_entries = 0
    for shard_path in files:
        try:
            data = json.loads(shard_path.read_text(encoding="utf-8"))
        except Exception as exc:
            errors.append(f"{shard_path.name}: invalid JSON ({exc})")
            continue

        if not isinstance(data, dict):
            errors.append(f"{shard_path.name}: root is not an object")
            continue

        for word, entry in data.items():
            total_entries += 1
            if not isinstance(word, str) or not word:
                errors.append(f"{shard_path.name}: empty or non-str key {word!r}")
                continue
            if not isinstance(entry, dict):
                errors.append(f"{shard_path.name}[{word}]: entry is not an object")
                continue
            if "r" in entry and not isinstance(entry["r"], str):
                errors.append(f"{shard_path.name}[{word}]: 'r' must be str")
            if "d" not in entry or not isinstance(entry["d"], list):
                errors.append(f"{shard_path.name}[{word}]: missing or non-list 'd'")
            else:
                for idx, group in enumerate(entry["d"]):
                    if not isinstance(group, dict) or not isinstance(group.get("t"), list):
                        errors.append(f"{shard_path.name}[{word}].d[{idx}]: invalid group")
                    elif any(not isinstance(item, str) for item in group["t"]):
                        errors.append(f"{shard_path.name}[{word}].d[{idx}].t: non-str item")
            if "e" in entry:
                if not isinstance(entry["e"], list):
                    errors.append(f"{shard_path.name}[{word}]: 'e' must be list")
                else:
                    for idx, pair in enumerate(entry["e"]):
                        if (
                            not isinstance(pair, list)
                            or len(pair) != 2
                            or not isinstance(pair[0], str)
                            or not isinstance(pair[1], str)
                        ):
                            errors.append(f"{shard_path.name}[{word}].e[{idx}]: invalid [en, tr] pair")
            if "en" in entry:
                if not isinstance(entry["en"], list):
                    errors.append(f"{shard_path.name}[{word}]: 'en' must be list")
                else:
                    for idx, item in enumerate(entry["en"]):
                        if not isinstance(item, dict) or not isinstance(item.get("d"), str):
                            errors.append(f"{shard_path.name}[{word}].en[{idx}]: invalid en def")
            if len(errors) >= 50:
                break

    if errors:
        for err in errors[:50]:
            print(err, file=sys.stderr)
        print(f"Schema check FAILED with {len(errors)}+ errors.", file=sys.stderr)
        return 1

    print(f"Schema check PASSED: {len(files)} shards, {total_entries} entries, 0 errors.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
