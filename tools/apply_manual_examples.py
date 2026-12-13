#!/usr/bin/env python3
"""Apply hand-written EN-TR example pairs from a JSONL file to dictionary shards.

Each input line must be ``{"w": ..., "en": ..., "tr": ...}``. Every pair is checked
with the same rules used by the Tatoeba pipeline plus an explicit headword check
for multi-word entries. Pass ``--apply`` to write; the default is a dry run.
"""
from __future__ import annotations

import argparse
import json
import re
import shutil
import sys
from datetime import datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
ENTR = ROOT / "src" / "bg" / "data" / "entr"
sys.path.insert(0, str(ROOT))

from tools.validate import load_blocklist, validate_pair  # noqa: E402


def has_unbalanced_quotes(text: str) -> bool:
    depth = 0
    for char in text:
        if char == "\u201c":
            depth += 1
        elif char == "\u201d":
            if depth == 0:
                return True
            depth -= 1
        elif char == '"':
            depth = 0 if depth else 1
    return depth != 0


def check_pair(word: str, en: str, tr: str, existing: list[str], blocklist: list[str]) -> tuple[bool, str]:
    ok, reason = validate_pair(word, en, tr, existing, blocklist)
    if not ok:
        return ok, reason
    if not re.search(rf"\b{re.escape(word)}\b", en, re.I):
        return False, "missing_headword"
    if has_unbalanced_quotes(en) or has_unbalanced_quotes(tr):
        return False, "unbalanced_quotes"
    return True, "ok"


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("source", type=Path)
    parser.add_argument("--apply", action="store_true")
    parser.add_argument("--max-per-entry", type=int, default=4)
    args = parser.parse_args()

    shards = {p.name: (p, json.loads(p.read_text(encoding="utf-8"))) for p in sorted(ENTR.glob("*.json"))}
    word_to_shard = {w: name for name, (_, data) in shards.items() for w in data}
    blocklist = load_blocklist()

    rows = [json.loads(line) for line in args.source.read_text(encoding="utf-8").splitlines() if line.strip()]
    changed: dict[str, set[str]] = {}
    added = 0
    rejects: dict[str, int] = {}

    for row in rows:
        word = str(row.get("w", "")).strip()
        en = str(row.get("en", "")).strip()
        tr = str(row.get("tr", "")).strip()
        shard = word_to_shard.get(word)
        if not shard:
            rejects["unknown_word"] = rejects.get("unknown_word", 0) + 1
            print(f"REJECT unknown_word: {word}")
            continue
        entry = shards[shard][1][word]
        examples = entry.get("e", [])
        existing = [p[0] for p in examples if isinstance(p, list) and p]
        if len(examples) >= args.max_per_entry:
            rejects["already_full"] = rejects.get("already_full", 0) + 1
            print(f"REJECT already_full: {word}")
            continue
        ok, reason = check_pair(word, en, tr, existing, blocklist)
        if not ok:
            rejects[reason] = rejects.get(reason, 0) + 1
            print(f"REJECT {reason}: {word} :: {en}")
            continue
        entry["e"] = examples + [[en, tr]]
        changed.setdefault(shard, set()).add(word)
        added += 1

    print(f"\nAccepted: {added} across {len(changed)} shards")
    for reason, count in sorted(rejects.items(), key=lambda item: -item[1]):
        print(f"  rejected {reason}: {count}")

    if not args.apply or not added:
        return 0

    stamp = datetime.now().strftime("%Y%m%d_%H%M%S")
    backup = ROOT / "work" / "backup" / f"manual_batch_{stamp}"
    backup.mkdir(parents=True, exist_ok=True)
    for name in changed:
        path, data = shards[name]
        shutil.copy2(path, backup / name)
        path.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")

    from tools.check_schema import main as check_schema

    if check_schema() != 0:
        for saved in backup.glob("*.json"):
            shutil.copy2(saved, ENTR / saved.name)
        print("Schema check failed; shards restored.")
        return 1
    print(f"Backup: {backup}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
