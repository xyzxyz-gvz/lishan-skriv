#!/usr/bin/env python3
"""Henter de LISHAN-lektioner, man giver links til, og deres lyd til data/.

Kør:  python3 scraper/scrape.py https://lishan.fak.dk/f/83/1_10 https://lishan.fak.dk/f/83/3_20
Kun standardbiblioteket. Højst én forespørgsel pr. sekund.

Skriver KUN til data/ (lessons.json, audio/*.mp3, report.json). Brugerens fremskridt ligger
i appens egen appdata-mappe og røres aldrig. Lydfiler slettes aldrig; findes de, hentes de ikke igen.
Lektioner lægges til efterhånden; en lektion, der hentes igen, erstatter kun sin egen gamle udgave.

Sidernes format (fundet ved at prøve):
  - Lektion = {kapitel}_{NN} med to cifre: 1_01, 1_10, 1_30, 1_31 ... (1_1 er det samme som 1_10).
    Lektioner der ikke findes, giver HTTP 500.
  - Siden er tabulatorsepareret tekst: Text 1-4, Sound 1-4, Category 1, Extra Info, Picture 1-4.
  - Lyd-suffiks følger kolonnen: _0 = skriftsprogsform (arabisk skrift), _1 = skriftsprogsflertal,
    _3 = dialektform (translitteration), _4 = dialektflertal. Mange listede filer findes ikke (404).
  - Talesprogssider: Text 1 = translitteration, Text 3 = flertal (translit), Text 4 = arabisk skrift.
    Skriftsprogssider (fx 3.20): Text 1 = arabisk med kasusendelse, Text 3 = flertal,
    Text 4 = pausalform uden endelse. De har ingen translitteration.
"""
import html
import json
import os
import re
import sys
import time
import urllib.error
import urllib.request
from datetime import datetime, timezone

BASE = "https://lishan.fak.dk"
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.path.join(ROOT, "data")
AUDIO = os.path.join(DATA, "audio")
MIN_GAP = 1.05  # sekunder mellem forespørgsler
ARABIC = re.compile(r"[؀-ۿ]")
SOUND = re.compile(r"/sound/ara/(ara\d+_(\d))\.mp3$")


class Missing(Exception):
    pass


_last = 0.0


def get(url):
    """Høflig GET. Missing ved 404/500, ellers op til 3 forsøg før den giver op."""
    global _last
    for attempt in range(3):
        time.sleep(max(0.0, _last + MIN_GAP - time.monotonic()))
        _last = time.monotonic()
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "LishanSkriv-scraper/1.0"})
            with urllib.request.urlopen(req, timeout=30) as r:
                return r.read()
        except urllib.error.HTTPError as e:
            if e.code in (404, 500):
                raise Missing(url)
            err = e
        except (urllib.error.URLError, TimeoutError, ConnectionError) as e:
            err = e
        time.sleep(5 * (attempt + 1))
    raise RuntimeError(f"{url}: {err}")


def clean(s):
    s = html.unescape(re.sub(r"<[^>]+>", "", s or ""))
    return re.sub(r"\s+", " ", s).strip()


LATIN = "A-Za-zÀ-ɏḀ-ỿʼʿɛ"  # inkl. ā ḍ ṣ ʼ ʿ ɛ
GLUE = [re.compile(f"([؀-ۿ])(?=[{LATIN}(])"), re.compile(f"([{LATIN})])(?=[؀-ۿ])")]
PUNCT = re.compile(r"^[-/،,.…]+$")
MARKERS = re.compile(r"\([^)]*\)|\+\s*pron\.?\s*suf\.?")
ARA_SPAN = re.compile(r'<span class="ARA">(.*?)</span>', re.S)


def split_text(s):
    """Tekst -> (arabisk skrift, resten). 'دَوْرٌdōr' -> ('دَوْرٌ', 'dōr'); 'صَحْرَاءُ (f)' -> ('صَحْرَاءُ', '(f)')."""
    for g in GLUE:
        s = g.sub(r"\1 ", s)
    toks, ar, rest = s.split(), [], []
    for i, t in enumerate(toks):
        # bindestreg og "..." mellem arabiske ord hører til skriften (أَبْيَضُ - بَيْضاءُ)
        if ARABIC.search(t) or (PUNCT.match(t) and ar and any(ARABIC.search(x) for x in toks[i + 1:])):
            ar.append(t)
        else:
            rest.append(t)
    return " ".join(ar), " ".join(rest)


def split_cell(raw):
    """Én celle. Står der et ARA-felt, er dets indhold skriften og resten translitteration."""
    m = ARA_SPAN.search(raw)
    if not m:
        return split_text(clean(raw))
    ar, rest = split_text(clean(m.group(1)))
    return ar, f"{rest} {clean(raw.replace(m.group(0), ' '))}".strip()


def parse_lesson(text):
    """Returnerer rækkerne fra én lektionsside. Tom liste hvis siden ikke er en ordliste."""
    lines = [l for l in text.splitlines() if l.strip()]
    if not lines or not lines[0].startswith("Text 1"):
        return []
    rows = []
    for line in lines[1:]:
        c = (line.split("\t") + [""] * 14)[:14]
        t1, t2, t3, t4 = (clean(x) for x in c[:4])
        if not (t1 or t4) or not t2:
            continue
        ar1, rest1 = split_cell(c[0])
        msa = bool(ar1)  # skriftsprogsrække: skriften står i Text 1, evt. med translitteration efter
        arabic, rest = (ar1, rest1) if msa else split_cell(c[3])
        sounds = {}
        for u in c[4:8]:
            m = SOUND.search(u.strip())
            if m:
                sounds[m.group(2)] = m.group(1) + ".mp3"
        rows.append({
            "translit": " ".join(MARKERS.sub("", rest).split()) if msa else t1,
            "dansk": t2,
            "flertal": t3,
            "arabisk": arabic,
            "arabisk_pausal": t4 if msa else "",  # Text 4: pausalform eller verbalsubstantiv
            "markering": " ".join(MARKERS.findall(rest)),
            "ordklasse": clean(c[8]),
            "ekstra": clean(c[9]),
            "skriftsprog": msa,
            "lyd": sounds,  # suffiks -> filnavn i data/audio (kun filer der findes efter download)
        })
    return rows


LINK = re.compile(r"^(?:https?://lishan\.fak\.dk)?/?f/(\d+)/(\d+)_(\d{1,2})/?$")


def parse_link(link):
    """'https://lishan.fak.dk/f/83/3_20' -> ('83', 3, '20'). Ét ciffer læses som decimal: 1_1 = 1.10."""
    m = LINK.match(link.strip())
    if not m:
        raise ValueError(f"ikke et LISHAN-lektionslink: {link}")
    course, ch, nn = m.groups()
    return course, int(ch), nn.ljust(2, "0")


def fetch_lesson(link):
    course, ch, nn = parse_link(link)
    url = f"{BASE}/f/{course}/{ch}_{nn}"
    try:
        rows = parse_lesson(get(url).decode("utf-8", "replace"))
    except Missing:
        rows = []
    if not rows:
        raise ValueError(f"{url} findes ikke eller er ikke en ordliste")
    return {"id": f"{ch}.{nn}", "kursus": course, "kapitel": ch, "url": url, "rows": rows}


def download_audio(lessons):
    os.makedirs(AUDIO, exist_ok=True)
    names = sorted({f for l in lessons.values() for r in l["rows"] for f in r["lyd"].values()})
    todo = [n for n in names if not os.path.exists(os.path.join(AUDIO, n))]
    print(f"Lyd: {len(names)} listede filer, {len(todo)} skal hentes (~{len(todo) * MIN_GAP / 60:.0f} min)")
    missing = set()
    for i, n in enumerate(todo, 1):
        try:
            data = get(f"{BASE}/sound/ara/{n}")
        except Missing:
            missing.add(n)
            continue
        tmp = os.path.join(AUDIO, n + ".part")
        with open(tmp, "wb") as f:
            f.write(data)
        os.replace(tmp, os.path.join(AUDIO, n))
        if i % 100 == 0:
            print(f"  {i}/{len(todo)}", flush=True)
    return missing


def word_key(r):
    return r["arabisk"] + "|" + r["translit"]


def report(lessons, missing_files=None):
    rows = [r for l in lessons.values() for r in l["rows"]]
    words = {}
    for r in rows:
        words.setdefault(word_key(r), r)
    uniq = list(words.values())
    rep = {
        "lektioner": len(lessons),
        "rækker": len(rows),
        "unikke_ord": len(uniq),
        "unikke_ord_uden_arabisk": sum(not r["arabisk"] for r in uniq),
        "unikke_ord_uden_translit": sum(not r["translit"] for r in uniq),
        "unikke_ord_uden_nogen_lyd": sum(not r["lyd"] for r in uniq),
        "unikke_ord_med_arabisk_uden_skriftsprogslyd": sum(bool(r["arabisk"]) and "0" not in r["lyd"] for r in uniq),
        "unikke_ord_uden_arabisk_eksempler": [r["translit"] for r in uniq if not r["arabisk"]][:15],
    }
    if missing_files is not None:  # kendes kun for det, der netop er hentet
        rep["listede_lydfiler_der_mangler_på_serveren"] = len(missing_files)
    return rep


def write_json(name, obj):
    path = os.path.join(DATA, name)
    with open(path + ".tmp", "w", encoding="utf-8") as f:
        json.dump(obj, f, ensure_ascii=False, indent=1)
    os.replace(path + ".tmp", path)  # atomisk: en afbrudt kørsel efterlader aldrig en halv fil


def main(links):
    if not links:
        sys.exit(__doc__)
    os.makedirs(DATA, exist_ok=True)
    path = os.path.join(DATA, "lessons.json")
    lessons = {}
    if os.path.exists(path):
        with open(path, encoding="utf-8") as f:
            lessons = {l["url"]: l for l in json.load(f)["lessons"]}

    new = {}
    for link in links:
        try:
            l = fetch_lesson(link)
        except ValueError as e:
            print(f"Springer over: {e}")
            continue
        new[l["url"]] = l
        print(f"  {l['id']}: {len(l['rows'])} ord", flush=True)
    if not new:
        return 1

    missing = download_audio(new)
    for l in new.values():
        for r in l["rows"]:
            r["lyd"] = {k: v for k, v in r["lyd"].items() if os.path.exists(os.path.join(AUDIO, v))}
    lessons.update(new)

    order = sorted(lessons.values(), key=lambda l: (l["kursus"], l["kapitel"], l["id"]))
    write_json("lessons.json", {"opdateret": datetime.now(timezone.utc).isoformat(timespec="seconds"),
                                "lessons": order})
    rep = {"hentet_nu": report(new, missing), "i_alt": report(lessons)}
    write_json("report.json", rep)
    print(json.dumps(rep, ensure_ascii=False, indent=1))


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
