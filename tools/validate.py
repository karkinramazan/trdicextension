#!/usr/bin/env python3
"""Validate candidate example pairs against extension quality rules."""
import json
import re
from difflib import SequenceMatcher
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
BLOCKLIST_PATH = ROOT / "tools" / "blocklist.txt"
RAW_PATH = ROOT / "work" / "raw" / "tatoeba.jsonl"
ACCEPTED_PATH = ROOT / "work" / "accepted.jsonl"
REJECTS_PATH = ROOT / "work" / "rejects.jsonl"

TR_SIGNAL_RE = re.compile(r"[çğıöşüÇĞİÖŞÜ]|\b(bir|ve|bu|için|ile|ama|çok|daha|ben|sen|o|biz|onlar|değil|var|yok)\b", re.I)


def load_blocklist() -> list[str]:
    if not BLOCKLIST_PATH.exists():
        return []
    return [line.strip().lower() for line in BLOCKLIST_PATH.read_text(encoding="utf-8").splitlines() if line.strip()]


def validate_pair(word: str, en: str, tr: str, existing_ens: list[str], blocklist: list[str]) -> tuple[bool, str]:
    e = (en or "").strip()
    t = (tr or "").strip()

    if any(ch in e or ch in t for ch in ("\n", "\r", "<", ">", "\u0000")):
        return False, "forbidden_char"
    if not (30 <= len(e) <= 120):
        return False, "en_length"
    if not re.match(r"^[A-Z].*[.!?]$", e):
        return False, "en_punctuation"
    if len(e.split()) < 6:
        return False, "en_word_count"
    if len(t) < 12 or len(t.split()) < 3:
        return False, "tr_length"
    if not re.search(r"[.!?]$", t):
        return False, "tr_punctuation"
    if t.lower() == e.lower():
        return False, "identical_to_en"
    if word.isalpha() and not re.search(rf"\b{re.escape(word)}\b", e, re.I):
        return False, "missing_headword"
    if not TR_SIGNAL_RE.search(t):
        return False, "no_turkish_signal"

    low_e = e.lower()
    low_t = t.lower()
    for bad in blocklist:
        # Match at a word boundary so innocent words containing a blocked
        # substring (e.g. "grape"/"scrape" containing "rape") are not rejected,
        # while derivatives starting with the blocked stem (e.g. "fucking") are.
        pat = rf"\b{re.escape(bad)}"
        if re.search(pat, low_e) or re.search(pat, low_t):
            return False, "blocklist"

    for prev in existing_ens:
        if SequenceMatcher(None, low_e, prev.lower()).ratio() > 0.8:
            return False, "near_duplicate"

    return True, "ok"


def main() -> int:
    blocklist = load_blocklist()
    if not RAW_PATH.exists():
        print(f"No raw file at {RAW_PATH}")
        return 1

    accepted_count = 0
    rejected_count = 0
    reason_counts: dict[str, int] = {}

    ACCEPTED_PATH.parent.mkdir(parents=True, exist_ok=True)
    with RAW_PATH.open("r", encoding="utf-8") as inp, \
         ACCEPTED_PATH.open("w", encoding="utf-8") as acc_f, \
         REJECTS_PATH.open("w", encoding="utf-8") as rej_f:
        for line in inp:
            if not line.strip():
                continue
            item = json.loads(line)
            w = item["w"]
            existing_ens = [p[0] for p in item.get("have", []) if isinstance(p, list) and p]
            kept = []
            for pair in item.get("e", []):
                if not isinstance(pair, list) or len(pair) != 2:
                    continue
                ok, reason = validate_pair(w, pair[0], pair[1], existing_ens, blocklist)
                if ok:
                    kept.append([pair[0].strip(), pair[1].strip()])
                    existing_ens.append(pair[0].strip())
                    accepted_count += 1
                else:
                    rejected_count += 1
                    reason_counts[reason] = reason_counts.get(reason, 0) + 1
                    rej_f.write(json.dumps({"w": w, "en": pair[0], "tr": pair[1], "reason": reason}, ensure_ascii=False) + "\n")
            if kept:
                acc_f.write(json.dumps({"w": w, "shard": item["shard"], "e": kept[: item.get("need", 4)]}, ensure_ascii=False) + "\n")

    print(f"Validation summary: accepted={accepted_count}, rejected={rejected_count}")
    for reason, cnt in sorted(reason_counts.items(), key=lambda x: -x[1]):
        print(f"  {reason}: {cnt}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
