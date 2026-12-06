#!/usr/bin/env python3
"""Add concise learner-friendly English definitions (entry.en) from Oxford 3000 & cikis_v2.json."""
import csv
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
ENTR_DIR = ROOT / "src" / "bg" / "data" / "entr"
OXFORD_CSV = Path("/tmp/oxford3000.csv")
CIKIS_JSON = ROOT / "cikis_v2.json"

POS_TR = {
    "noun": "isim",
    "verb": "fiil",
    "adjective": "sıfat",
    "adverb": "zarf",
    "pronoun": "zamir",
    "preposition": "edat",
    "conjunction": "bağlaç",
    "interjection": "ünlem",
    "idiom": "deyim",
    "phrasal verb": "fiil",
}


def simplify_en_def(text: str) -> str:
    if not text or not isinstance(text, str):
        return ""
    s = re.sub(r"\s+", " ", text).strip()
    # Strip leading bracketed grammar tags like "[uncountable] " or "(formal) "
    s = re.sub(r"^(?:\[[^\]]+\]|\([^)]+\))\s*", "", s).strip()
    s = re.sub(r"^(?:\[[^\]]+\]|\([^)]+\))\s*", "", s).strip()
    # Drop trailing parenthetical examples/synonyms like "(= ...)" or "(especially ...)"
    s = re.sub(r"\s*\((?:=|especially|often|used|e\.g\.|for example)[^)]*\)", "", s, flags=re.I).strip()
    # Keep first clause before semicolon if it's already meaningful
    if ";" in s:
        first = s.split(";", 1)[0].strip()
        if len(first) >= 18:
            s = first
    # Cap cleanly at <= 100 chars on a word boundary
    if len(s) > 100:
        cut = s[:98].rsplit(" ", 1)[0].rstrip(",;:")
        s = cut + "…" if len(cut) >= 20 else s[:97] + "…"
    return s.strip()


def main() -> int:
    # word -> list of (pos_en, def_str)
    collected: dict[str, list[dict[str, str]]] = {}

    def add_def(word: str, pos: str, raw_def: str) -> None:
        w = (word or "").strip().lower()
        if not w:
            return
        d = simplify_en_def(raw_def)
        if len(d) < 8:
            return
        p = POS_TR.get((pos or "").strip().lower(), (pos or "").strip().lower())
        bucket = collected.setdefault(w, [])
        if len(bucket) >= 3:
            return
        low = d.lower()
        if any(item["d"].lower() == low for item in bucket):
            return
        bucket.append({"p": p, "d": d})

    if OXFORD_CSV.exists():
        with OXFORD_CSV.open("r", encoding="utf-8", newline="") as f:
            reader = csv.DictReader(f)
            for row in reader:
                add_def(row.get("Word", ""), row.get("Part of Speech", ""), row.get("Definition", ""))

    if CIKIS_JSON.exists():
        cikis = json.loads(CIKIS_JSON.read_text(encoding="utf-8"))
        for item in cikis.get("entries", []):
            add_def(item.get("entry", ""), item.get("part_of_speech", ""), item.get("meaning", ""))

    updated_words = 0
    total_bytes = 0
    for shard_path in sorted(ENTR_DIR.glob("*.json")):
        data = json.loads(shard_path.read_text(encoding="utf-8"))
        changed = False
        for word, entry in data.items():
            if word in collected:
                entry["en"] = collected[word]
                updated_words += 1
                changed = True
        if changed:
            text = json.dumps(data, ensure_ascii=False, separators=(",", ":"))
            shard_path.write_text(text, encoding="utf-8")
            total_bytes += len(text.encode("utf-8"))
        else:
            total_bytes += shard_path.stat().st_size

    print(f"Added concise English learner definitions to {updated_words} headwords ({total_bytes / (1024 * 1024):.2f} MB total).")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
