#!/usr/bin/env python3
"""Build prioritized work/queue.jsonl of headwords needing quality examples."""
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
ENTR_DIR = ROOT / "src" / "bg" / "data" / "entr"
WORDFORMS_PATH = ROOT / "src" / "bg" / "data" / "wordforms.json"
OUT_PATH = ROOT / "work" / "queue.jsonl"

TIER_TARGET = {"A": 4, "B": 3, "C": 2, "D": 1}


def passes_quality(en: str, tr: str, word: str) -> bool:
    e = en.strip()
    t = tr.strip()
    if not (30 <= len(e) <= 120):
        return False
    if not re.match(r"^[A-Z].*[.!?]$", e):
        return False
    if len(e.split()) < 6:
        return False
    if len(t) < 12 or len(t.split()) < 3 or t.lower() == e.lower():
        return False
    if word.isalpha() and not re.search(rf"\b{re.escape(word)}\b", e, re.I):
        return False
    return True


def main() -> int:
    wordforms = set()
    if WORDFORMS_PATH.exists():
        wordforms = set(json.loads(WORDFORMS_PATH.read_text(encoding="utf-8")).keys())

    rows = []
    for shard_path in sorted(ENTR_DIR.glob("*.json")):
        data = json.loads(shard_path.read_text(encoding="utf-8"))
        for word, entry in data.items():
            if not re.fullmatch(r"[a-z]{2,20}", word):
                continue
            is_form = word in wordforms
            has_ipa = bool(entry.get("r"))
            existing = entry.get("e", [])
            passing = [p for p in existing if isinstance(p, list) and len(p) == 2 and passes_quality(p[0], p[1], word)]

            if is_form:
                tier = "D"
            elif has_ipa and 4 <= len(word) <= 10 and len(entry.get("d", [])) >= 2:
                tier = "A"
            elif has_ipa or 3 <= len(word) <= 8:
                tier = "B"
            else:
                tier = "C"

            target = TIER_TARGET[tier]
            need = target - len(passing)
            if need <= 0:
                continue

            senses = []
            for g in entry.get("d", [])[:3]:
                terms = [t[:60] for t in g.get("t", [])[:3] if isinstance(t, str) and t.strip()]
                if terms:
                    senses.append({"p": g.get("p", ""), "t": terms})
            if not senses:
                continue

            rows.append({
                "w": word,
                "shard": shard_path.name,
                "tier": tier,
                "form": is_form,
                "r": entry.get("r", ""),
                "senses": senses,
                "have": passing,
                "need": need,
                "_sort": ({"A": 0, "B": 1, "C": 2, "D": 3}[tier], 1 if is_form else 0, -len(entry.get("d", [])), len(passing), word),
            })

    rows.sort(key=lambda r: r["_sort"])
    OUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    with OUT_PATH.open("w", encoding="utf-8") as fh:
        for r in rows:
            r.pop("_sort", None)
            fh.write(json.dumps(r, ensure_ascii=False) + "\n")

    by_tier = {t: sum(1 for r in rows if r["tier"] == t) for t in ("A", "B", "C", "D")}
    print(f"Wrote {len(rows)} entries to {OUT_PATH} | by tier: {by_tier}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
