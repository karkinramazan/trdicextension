import unittest
from pathlib import Path
import sys

TOOLS_DIR = Path(__file__).resolve().parents[1]
if str(TOOLS_DIR) not in sys.path:
    sys.path.insert(0, str(TOOLS_DIR))

from validate import validate_pair


class PipelineTests(unittest.TestCase):
    def test_valid_pair_passes(self):
        ok, reason = validate_pair(
            "borrow",
            "Can I borrow your umbrella until the rain stops?",
            "Yağmur dinene kadar şemsiyeni ödünç alabilir miyim?",
            [],
            ["fuck"],
        )
        self.assertTrue(ok, reason)

    def test_short_or_untranslated_or_missing_word_fails(self):
        self.assertFalse(validate_pair("run", "Run fast.", "Hızlı koş.", [], [])[0])
        self.assertFalse(validate_pair("run", "The dog walked slowly down the quiet street.", "Köpek sessiz sokakta yavaşça yürüdü.", [], [])[0])
        self.assertFalse(validate_pair("run", "The athletes run around the stadium track every morning.", "The athletes run around the stadium track every morning.", [], [])[0])
        self.assertFalse(validate_pair("run", "The athletes run around the stadium track every morning.", "<a>bad</a>", [], [])[0])
        self.assertFalse(validate_pair("run", "The athletes run around the stadium track every morning.", "Bu çok kötü bir cümle.", [], ["kötü"])[0])

    def test_blocklist_matches_word_boundary_prefix_only(self):
        # Innocent words containing a blocked substring must pass (Scunthorpe).
        ok, reason = validate_pair(
            "grape",
            "She picked a ripe grape from the vine this morning.",
            "Bu sabah asmadan olgun bir üzüm kopardı.",
            [],
            ["rape", "shit"],
        )
        self.assertTrue(ok, reason)
        ok, reason = validate_pair(
            "scrape",
            "He had to scrape the ice off the car windshield carefully.",
            "Arabanın ön camındaki buzu özenle kazımak zorunda kaldı.",
            [],
            ["rape", "shit"],
        )
        self.assertTrue(ok, reason)
        # Derivatives starting with the blocked stem still fail.
        self.assertFalse(
            validate_pair(
                "run",
                "The fucking dog ran around the stadium every morning.",
                "Bu lanet köpek her sabah stadyumun etrafında koştu.",
                [],
                ["fuck"],
            )[0]
        )


if __name__ == "__main__":
    unittest.main()
