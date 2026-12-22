#!/usr/bin/env python3
"""Split src/bg/data/entr/{a..z,other}.json into 2-letter prefix shards under entr_2/."""
from __future__ import annotations

import json
import re
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "src" / "bg" / "data" / "entr"
OUT = ROOT / "src" / "bg" / "data" / "entr_2"


def prefix_key(word: str) -> str:
    w = (word or "").strip().lower()
    if len(w) >= 2 and re.fullmatch(r"[a-z]{2}", w[:2]):
        return w[:2]
    if len(w) >= 1 and re.fullmatch(r"[a-z]", w[0]):
        return f"{w[0]}_"
    return "other"


def main() -> int:
    OUT.mkdir(parents=True, exist_ok=True)
    buckets: dict[str, dict] = defaultdict(dict)
    total = 0

    for shard_path in sorted(SRC.glob("*.json")):
        data = json.loads(shard_path.read_text(encoding="utf-8"))
        for word, entry in data.items():
            buckets[prefix_key(word)][word] = entry
            total += 1

    max_bytes = 0
    for key, entries in sorted(buckets.items()):
        out_path = OUT / f"{key}.json"
        payload = json.dumps(entries, ensure_ascii=False, separators=(",", ":"))
        out_path.write_text(payload, encoding="utf-8")
        max_bytes = max(max_bytes, len(payload.encode("utf-8")))

    print(
        f"Wrote {len(buckets)} prefix shards ({total} entries) to {OUT} "
        f"| largest shard: {max_bytes / 1024:.1f} KB"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
