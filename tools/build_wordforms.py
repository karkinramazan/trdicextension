#!/usr/bin/env python3
"""Generate src/bg/data/wordforms.json for inflected forms missing from entr shards."""
import json
import re
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
ENTR_DIR = ROOT / "src" / "bg" / "data" / "entr"
OUT_PATH = ROOT / "src" / "bg" / "data" / "wordforms.json"

VOWELS = set("aeiou")

IRREGULAR_FORMS: dict[str, list[str]] = {
    "am": ["be"], "is": ["be"], "are": ["be"], "was": ["be"], "were": ["be"], "been": ["be"], "being": ["be"],
    "has": ["have"], "had": ["have"], "having": ["have"],
    "does": ["do"], "did": ["do"], "done": ["do"],
    "went": ["go"], "gone": ["go"], "goes": ["go"],
    "saw": ["see", "saw"], "seen": ["see"],
    "ate": ["eat"], "eaten": ["eat"],
    "took": ["take"], "taken": ["take"],
    "gave": ["give"], "given": ["give"],
    "came": ["come"], "became": ["become"],
    "knew": ["know"], "known": ["know"],
    "got": ["get"], "gotten": ["get"],
    "made": ["make"], "said": ["say"], "told": ["tell"],
    "found": ["find"], "thought": ["think"], "felt": ["feel"],
    "left": ["leave"], "kept": ["keep"], "held": ["hold"],
    "wrote": ["write"], "written": ["write"],
    "spoke": ["speak"], "spoken": ["speak"],
    "broke": ["break"], "broken": ["break"],
    "chose": ["choose"], "chosen": ["choose"],
    "drove": ["drive"], "driven": ["drive"],
    "rode": ["ride"], "ridden": ["ride"],
    "rose": ["rise"], "risen": ["rise"],
    "flew": ["fly"], "flown": ["fly"],
    "grew": ["grow"], "grown": ["grow"],
    "threw": ["throw"], "thrown": ["throw"],
    "drew": ["draw"], "drawn": ["draw"],
    "ran": ["run"], "swam": ["swim"], "swum": ["swim"],
    "began": ["begin"], "begun": ["begin"],
    "sang": ["sing"], "sung": ["sing"],
    "drank": ["drink"], "drunk": ["drink"],
    "rang": ["ring"], "rung": ["ring"],
    "sank": ["sink"], "sunk": ["sink"],
    "bought": ["buy"], "brought": ["bring"], "caught": ["catch"],
    "taught": ["teach"], "fought": ["fight"], "sought": ["seek"],
    "sold": ["sell"], "paid": ["pay"], "laid": ["lay"],
    "led": ["lead"], "fed": ["feed"], "met": ["meet"],
    "sat": ["sit"], "stood": ["stand"], "understood": ["understand"],
    "lost": ["lose"], "won": ["win"], "built": ["build"],
    "sent": ["send"], "spent": ["spend"], "lent": ["lend"],
    "slept": ["sleep"], "wept": ["weep"], "swept": ["sweep"],
    "heard": ["hear"], "wore": ["wear"], "worn": ["wear"],
    "tore": ["tear"], "torn": ["tear"], "bore": ["bear"], "born": ["bear"],
    "fell": ["fall"], "fallen": ["fall"],
    "forgot": ["forget"], "forgotten": ["forget"],
    "hid": ["hide"], "hidden": ["hide"],
    "bit": ["bite"], "bitten": ["bite"],
    "forgave": ["forgive"], "forgiven": ["forgive"],
    "froze": ["freeze"], "frozen": ["freeze"],
    "stole": ["steal"], "stolen": ["steal"],
    "woke": ["wake"], "woken": ["wake"],
    "mice": ["mouse"], "lice": ["louse"], "men": ["man"], "women": ["woman"],
    "children": ["child"], "feet": ["foot"], "teeth": ["tooth"], "geese": ["goose"],
    "oxen": ["ox"], "people": ["person"], "leaves": ["leaf"], "knives": ["knife"],
    "wives": ["wife"], "lives": ["life"], "wolves": ["wolf"], "halves": ["half"],
    "shelves": ["shelf"], "thieves": ["thief"], "calves": ["calf"], "loaves": ["loaf"],
    "cacti": ["cactus"], "fungi": ["fungus"], "nuclei": ["nucleus"], "radii": ["radius"],
    "analyses": ["analysis"], "bases": ["basis", "base"], "crises": ["crisis"],
    "theses": ["thesis"], "diagnoses": ["diagnosis"], "hypotheses": ["hypothesis"],
    "phenomena": ["phenomenon"], "criteria": ["criterion"], "data": ["datum"],
    "media": ["medium"], "alumni": ["alumnus"],
    "better": ["good", "well"], "best": ["good", "well"],
    "worse": ["bad"], "worst": ["bad"],
    "farther": ["far"], "farthest": ["far"], "further": ["far"], "furthest": ["far"],
}


def generate_regular_forms(word: str) -> list[str]:
    forms: list[str] = []
    n = len(word)
    if n < 3 or not word.isalpha():
        return forms

    # Plural / 3rd-person -s/-es/-ies
    if word.endswith(("s", "x", "z", "ch", "sh")):
        forms.append(word + "es")
    elif word.endswith("y") and word[-2] not in VOWELS:
        forms.append(word[:-1] + "ies")
    else:
        forms.append(word + "s")

    # -ed / -ing / -er / -est
    if word.endswith("e") and not word.endswith(("ee", "ye", "oe")):
        forms.extend([word + "d", word[:-1] + "ing", word + "r", word + "st"])
    elif word.endswith("y") and word[-2] not in VOWELS:
        stem = word[:-1]
        forms.extend([stem + "ied", word + "ing", stem + "ier", stem + "iest"])
    else:
        forms.extend([word + "ed", word + "ing", word + "er", word + "est"])
        # CVC consonant doubling for short words
        if (
            3 <= n <= 6
            and word[-1] not in "wxy"
            and word[-1] not in VOWELS
            and word[-2] in VOWELS
            and word[-3] not in VOWELS
        ):
            d = word + word[-1]
            forms.extend([d + "ed", d + "ing", d + "er", d + "est"])

    # -ly adverb
    if word.endswith("y") and word[-2] not in VOWELS:
        forms.append(word[:-1] + "ily")
    elif word.endswith("le") and n > 3 and word[-3] not in VOWELS:
        forms.append(word[:-1] + "y")
    elif word.endswith("ic"):
        forms.append(word + "ally")
    else:
        forms.append(word + "ly")

    return forms


def main() -> int:
    headwords: set[str] = set()
    core_words: list[str] = []
    for shard in sorted(ENTR_DIR.glob("*.json")):
        data = json.loads(shard.read_text(encoding="utf-8"))
        for w, entry in data.items():
            headwords.add(w)
            # Prioritize core vocabulary (words with IPA or examples, or short common stems)
            if re.fullmatch(r"[a-z]{3,12}", w) and (entry.get("r") or entry.get("e") or len(w) <= 8):
                core_words.append(w)

    mapping: dict[str, list[str]] = defaultdict(list)

    # Irregular forms first (only if not already a headword in shards)
    for form, stems in IRREGULAR_FORMS.items():
        if form in headwords:
            continue
        valid_stems = [s for s in stems if s in headwords] or stems
        for s in valid_stems:
            if s not in mapping[form]:
                mapping[form].append(s)

    # Regular inflections of core vocabulary, capped to keep file < 4.5 MB
    MAX_FORMS = 140000
    for word in sorted(core_words):
        if len(mapping) >= MAX_FORMS:
            break
        for form in generate_regular_forms(word):
            if form in headwords:
                continue
            if word not in mapping[form] and len(mapping[form]) < 3:
                mapping[form].append(word)

    out = dict(sorted(mapping.items()))
    text = json.dumps(out, ensure_ascii=False, separators=(",", ":"))
    OUT_PATH.write_text(text, encoding="utf-8")
    size_mb = OUT_PATH.stat().st_size / (1024 * 1024)
    print(f"Generated {OUT_PATH} with {len(out)} inflected forms ({size_mb:.2f} MB).")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
