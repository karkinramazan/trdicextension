#!/usr/bin/env python3
"""Stage 1 deterministic repair of unbalanced parentheses and duplicates in d[].t."""
import json
import re
import shutil
from datetime import datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
ENTR_DIR = ROOT / "src" / "bg" / "data" / "entr"
BACKUP_DIR = ROOT / "work" / "backup" / f"repair_defs_{datetime.now().strftime('%Y%m%d_%H%M%S')}"


def paren_balance(text: str) -> int:
    return text.count("(") - text.count(")")


def clean_stray_parens(text: str) -> str:
    s = re.sub(r"\s+", " ", text).strip()
    # Fix "(mim.) )..." -> "(mim.) ..."
    s = re.sub(r"(\([^)]+\))\s*\)", r"\1 ", s).strip()
    # Remove unmatched extra closing parens from the end
    while paren_balance(s) < 0 and s.endswith(")"):
        s = s[:-1].strip()
    # Remove orphan opening paren with no content after it (e.g. "(Not" or "foo (")
    if paren_balance(s) > 0:
        s = re.sub(r"\(\s*$", "", s).strip()
    # If still one unclosed '(' in a short trailing/leading tag, close it cleanly if safe
    if paren_balance(s) == 1 and re.match(r"^\([^()]{2,25}$", s):
        s = s + ")"
    return re.sub(r"\s+", " ", s).strip()


def repair_list(items: list[str]) -> tuple[list[str], int]:
    merged_count = 0
    out: list[str] = []
    i = 0
    while i < len(items):
        cur = items[i].strip()
        if not cur:
            i += 1
            continue
        bal = paren_balance(cur)
        while bal > 0 and i + 1 < len(items):
            i += 1
            nxt = items[i].strip()
            if nxt:
                cur = f"{cur}, {nxt}"
                bal = paren_balance(cur)
                merged_count += 1
        cur = clean_stray_parens(cur)
        if cur:
            out.append(cur)
        i += 1

    # Deduplicate preserving order
    deduped: list[str] = []
    seen: set[str] = set()
    for item in out:
        if item and item not in seen:
            seen.add(item)
            deduped.append(item)
    return deduped, merged_count


def main() -> int:
    files = sorted(ENTR_DIR.glob("*.json"))
    BACKUP_DIR.mkdir(parents=True, exist_ok=True)

    changed_entries = 0
    merged_strings = 0
    still_unbalanced = []
    total_defs = 0

    for shard_path in files:
        shutil.copy2(shard_path, BACKUP_DIR / shard_path.name)
        data = json.loads(shard_path.read_text(encoding="utf-8"))
        shard_changed = False

        for word, entry in data.items():
            entry_changed = False
            for group in entry.get("d", []):
                orig = group.get("t", [])
                repaired, merged = repair_list(orig)
                total_defs += len(repaired)
                if merged:
                    merged_strings += merged
                if repaired != orig:
                    group["t"] = repaired
                    entry_changed = True
                for item in repaired:
                    if paren_balance(item) != 0:
                        still_unbalanced.append((shard_path.name, word, item))
            if entry_changed:
                changed_entries += 1
                shard_changed = True

        if shard_changed:
            shard_path.write_text(
                json.dumps(data, ensure_ascii=False, separators=(",", ":")),
                encoding="utf-8",
            )

    pct = (len(still_unbalanced) / total_defs * 100) if total_defs else 0.0
    print(f"Backup saved to: {BACKUP_DIR}")
    print(f"Changed entries: {changed_entries}")
    print(f"Merged strings: {merged_strings}")
    print(f"Total def strings: {total_defs}")
    print(f"Still unbalanced: {len(still_unbalanced)} ({pct:.3f}%)")
    for sample in still_unbalanced[:10]:
        print("  sample:", sample)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
