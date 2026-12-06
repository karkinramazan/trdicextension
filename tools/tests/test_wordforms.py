import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
ENTR_DIR = ROOT / "src" / "bg" / "data" / "entr"
WORDFORMS_PATH = ROOT / "src" / "bg" / "data" / "wordforms.json"


def test_wordforms_valid_and_under_5mb():
    assert WORDFORMS_PATH.exists()
    assert WORDFORMS_PATH.stat().st_size < 5 * 1024 * 1024
    data = json.loads(WORDFORMS_PATH.read_text(encoding="utf-8"))
    assert isinstance(data, dict) and len(data) > 1000


def test_common_inflections_resolvable():
    headwords = set()
    for shard in ENTR_DIR.glob("*.json"):
        headwords.update(json.loads(shard.read_text(encoding="utf-8")).keys())
    wordforms = json.loads(WORDFORMS_PATH.read_text(encoding="utf-8"))

    checks = [
        ("went", "go"), ("mice", "mouse"), ("studies", "study"),
        ("better", "good"), ("running", "run"), ("wolves", "wolf"),
        ("analyses", "analysis"), ("children", "child"), ("feet", "foot"),
        ("teeth", "tooth"), ("geese", "goose"), ("men", "man"),
        ("women", "woman"), ("leaves", "leaf"), ("knives", "knife"),
        ("saw", "see"), ("took", "take"), ("gave", "give"),
        ("wrote", "write"), ("spoke", "speak"), ("broke", "break"),
        ("chose", "choose"), ("drove", "drive"), ("flew", "fly"),
        ("grew", "grow"), ("threw", "throw"), ("knew", "know"),
        ("bought", "buy"), ("brought", "bring"), ("caught", "catch"),
        ("taught", "teach"), ("fought", "fight"), ("thought", "think"),
        ("kept", "keep"), ("slept", "sleep"), ("built", "build"),
        ("spent", "spend"), ("sent", "send"), ("fell", "fall"),
        ("wore", "wear"), ("stole", "steal"), ("froze", "freeze"),
    ]
    for form, expected_stem in checks:
        assert (form in headwords) or (expected_stem in wordforms.get(form, [])), (
            f"{form} -> {expected_stem} missing from both headwords and wordforms"
        )
