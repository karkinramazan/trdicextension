#!/usr/bin/env python3
"""Match missing words from work/queue.jsonl against local OPUS Tatoeba EN-TR corpus (0 LLM tokens)."""
import argparse
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
QUEUE_PATH = ROOT / "work" / "queue.jsonl"
RAW_PATH = ROOT / "work" / "raw" / "tatoeba.jsonl"
OPUS_EN = Path("/tmp/opus-tatoeba/Tatoeba.en-tr.en")
OPUS_TR = Path("/tmp/opus-tatoeba/Tatoeba.en-tr.tr")

TOKEN_RE = re.compile(r"[a-z]{2,20}")


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--tier", default="A", help="Tier to process (A, B, C, D, or ALL)")
    parser.add_argument("--limit", type=int, default=200, help="Max queue words (0 for unlimited)")
    args = parser.parse_args()

    if not OPUS_EN.exists() or not OPUS_TR.exists():
        print(f"Missing OPUS Tatoeba files at {OPUS_EN} / {OPUS_TR}")
        return 1

    targets: dict[str, dict] = {}
    with QUEUE_PATH.open("r", encoding="utf-8") as qf:
        for line in qf:
            if not line.strip():
                continue
            row = json.loads(line)
            if args.tier != "ALL" and row["tier"] != args.tier:
                continue
            targets[row["w"]] = row
            if args.limit > 0 and len(targets) >= args.limit:
                break

    candidates: dict[str, list[list[str]]] = {w: [] for w in targets}
    seen_en: dict[str, set[str]] = {w: {p[0].strip().lower() for p in r.get("have", [])} for w, r in targets.items()}

    with OPUS_EN.open("r", encoding="utf-8") as f_en, OPUS_TR.open("r", encoding="utf-8") as f_tr:
        for en_raw, tr_raw in zip(f_en, f_tr):
            en = en_raw.strip()
            tr = tr_raw.strip()
            if not (30 <= len(en) <= 120):
                continue
            if not re.match(r"^[A-Z].*[.!?]$", en):
                continue
            if len(en.split()) < 6 or len(tr) < 12 or len(tr.split()) < 3:
                continue
            if not re.search(r"[.!?]$", tr):
                continue

            for tok in set(TOKEN_RE.findall(en.lower())):
                if tok not in targets:
                    continue
                need = targets[tok]["need"]
                if len(candidates[tok]) >= need * 2:
                    continue
                low_en = en.lower()
                if low_en in seen_en[tok]:
                    continue
                seen_en[tok].add(low_en)
                candidates[tok].append([en, tr])

    RAW_PATH.parent.mkdir(parents=True, exist_ok=True)
    total_pairs = 0
    words_with_hits = 0
    with RAW_PATH.open("w", encoding="utf-8") as out_f:
        for w, row in targets.items():
            pairs = candidates[w]
            if pairs:
                words_with_hits += 1
                total_pairs += len(pairs)
            out_f.write(json.dumps({
                "w": w,
                "shard": row["shard"],
                "need": row["need"],
                "have": row["have"],
                "e": pairs,
            }, ensure_ascii=False) + "\n")

    print(f"Matched {total_pairs} candidate pairs for {words_with_hits}/{len(targets)} words -> {RAW_PATH}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
