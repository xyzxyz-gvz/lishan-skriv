import os
import unittest

from scrape import parse_lesson, parse_link, split_text

HERE = os.path.dirname(os.path.abspath(__file__))


def fixture(name):
    with open(os.path.join(HERE, "fixtures", name), encoding="utf-8") as f:
        return f.read()


class ParseTest(unittest.TestCase):
    def test_dialect_page(self):
        rows = parse_lesson(fixture("ea.txt"))
        self.assertEqual(rows[0]["translit"], "miš mumkin")
        self.assertEqual(rows[0]["arabisk"], "")  # dialektudtryk uden skrift
        muh = next(r for r in rows if r["translit"] == "muhandis")
        self.assertEqual(muh["arabisk"], "مُهَنْدِسٌ")
        self.assertEqual(muh["flertal"], "muhandisīn")
        self.assertEqual(muh["ordklasse"], "nomen")
        self.assertEqual(muh["lyd"], {"3": "ara217_3.mp3", "4": "ara217_4.mp3", "0": "ara217_0.mp3"})
        self.assertFalse(muh["skriftsprog"])

    def test_msa_page(self):
        rows = parse_lesson(fixture("msa.txt"))
        sahra = next(r for r in rows if r["dansk"] == "ørken")
        self.assertEqual(sahra["arabisk"], "صَحْرَاءُ")
        self.assertEqual(sahra["markering"], "(f)")
        self.assertEqual(sahra["arabisk_pausal"], "صَحْرَاء")
        self.assertEqual(sahra["translit"], "")
        self.assertTrue(sahra["skriftsprog"])

    def test_not_a_word_list(self):
        self.assertEqual(parse_lesson("<!DOCTYPE html><title>Server Error</title>"), [])

    def test_split_text(self):
        self.assertEqual(split_text("بَلَدٌ (m,f)"), ("بَلَدٌ", "(m,f)"))
        self.assertEqual(split_text("دَوْرٌdōr"), ("دَوْرٌ", "dōr"))

    def test_mixed_page(self):
        rows = {r["dansk"][:9]: r for r in parse_lesson(fixture("blandet.txt"))}
        self.assertEqual((rows["forårsløg"]["arabisk"], rows["forårsløg"]["translit"]), ("بَصَل اَخْضَر", "baṣal axḍar"))
        self.assertEqual((rows["kopter"]["arabisk"], rows["kopter"]["translit"]), ("قُبْطِيٌ", "ʼibṭi"))

    def test_forms(self):
        hvid, top = parse_lesson(fixture("former.txt"))
        self.assertEqual(hvid["arabisk"], "أَبْيَضُ - بَيْضاءُ")
        self.assertEqual(top["arabisk"], "في مُنْتَهَى الـ...")

    def test_parse_link(self):
        self.assertEqual(parse_link("https://lishan.fak.dk/f/83/3_20"), ("83", 3, "20"))
        self.assertEqual(parse_link("https://lishan.fak.dk/f/83/1_01"), ("83", 1, "01"))
        self.assertEqual(parse_link("/f/83/1_1"), ("83", 1, "10"))
        with self.assertRaises(ValueError):
            parse_link("https://evil.example/f/83/1_10")


if __name__ == "__main__":
    unittest.main()
