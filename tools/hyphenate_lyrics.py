"""Give the aligned lyrics their word hyphens ("Nie-" "mand") from the MusicXML `syllabic`, without aligning again
(editor corrections stay). For each note of web/data/NN.json, the score notes at the same bar and beat are looked up
(scores/angepasst/NN.musicxml, else scores/NN.musicxml, read with the engine's score_from_musicxml, which ends a
running-on syllable in "-"); when one of their verse texts is the note's lyric plus "-", the note gets it.
Prints per file how many lyrics matched and how many got a hyphen.

Usage (content root): python tools/hyphenate_lyrics.py [--write] [NN ...]
"""

import json
import subprocess
import sys
import tempfile
from pathlib import Path

from phrases import norm, read_docx_lines

ROOT = Path.cwd()  # content root (mp.ps1 -Content sets the working directory)
ENGINE = Path(__file__).resolve().parent / "score_from_musicxml.py"


def score_texts(xml: Path) -> dict:
    """(bar, beat) -> set of the lyric texts sung there in any verse."""
    with tempfile.TemporaryDirectory() as tmp:
        out = Path(tmp) / "s.json"
        subprocess.run([sys.executable, str(ENGINE), str(xml), str(out)], check=True, capture_output=True)
        notes = json.loads(out.read_text(encoding="utf-8"))["notes"]
    texts = {}
    for n in notes:
        for t in n.get("lyrics") or [n.get("lyric")]:
            if t:
                texts.setdefault((n["bar"], round(n["beat"], 3)), set()).add(t)
    return texts


def at(texts: dict, n: dict, shift: int) -> set:
    return texts.get((n.get("bar", -99) + shift, round(n.get("beat", -1), 3)), set())


def hyphenate(path: Path, texts: dict, write: bool) -> None:
    raw = path.read_text(encoding="utf-8")
    song = json.loads(raw)
    sung = [n for n in song["notes"] if n.get("lyric") and not n["lyric"].endswith("-")]
    # data bars may count from 0 where the score counts from 1 (pickup): take the bar shift that matches most lyrics
    shift = max(range(-2, 3), key=lambda d: sum(n["lyric"] in at(texts, n, d) or n["lyric"] + "-" in at(texts, n, d) for n in sung))
    lyric, hyph, unmatched = 0, 0, []
    for n in sung:
        ly = n["lyric"]
        lyric += 1
        here = at(texts, n, shift)
        if ly + "-" in here and ly not in here:
            n["lyric"] = ly + "-"
            hyph += 1
        elif ly not in here:
            unmatched.append(f"{n.get('bar')}:{n.get('beat')} {ly}")
    print(f"{path.relative_to(ROOT)}: bar shift {shift}, {lyric} lyrics, {hyph} hyphenated, {len(unmatched)} unmatched {unmatched[:6]}")
    words = by_docx(song, path.stem) if unmatched else []
    if words:
        print(f"  from the lyric sheet: {len(words)} words {sorted(set(words))}")
    if write and (hyph or words):
        compact = "\n" not in raw.strip()  # keep the file's format, so the diff shows only the lyrics
        text = json.dumps(song, ensure_ascii=False, separators=(",", ":")) if compact else json.dumps(song, ensure_ascii=False, indent=1)
        path.write_text(text, encoding="utf-8")


def by_docx(song: dict, nn: str) -> list:
    """Scores without word marks: per role, the longest run of 2-4 syllables (no punctuation inside) that spells a word
    of the lyric sheet gets its hyphens. Returns the words found."""
    docx = sorted((ROOT / "sources" / "text").glob(f"{nn}*.docx"))
    vocab = {norm(w) for line in (read_docx_lines(docx[0]) if docx else []) for w in line.replace("-", " ").split()}
    extra = ROOT / "sources" / "text" / f"{nn}_words.txt"  # for lyric sheets that are only an image
    vocab |= {norm(w) for w in (extra.read_text(encoding="utf-8").split() if extra.exists() else [])}
    found = []
    for role in {n.get("role") for n in song["notes"]}:
        notes = sorted((n for n in song["notes"] if n.get("role") == role and n.get("lyric")), key=lambda n: n["start"])
        i = 0
        while i < len(notes):
            for k in (4, 3, 2):
                run = notes[i : i + k]
                inner = [n["lyric"] for n in run[:-1]]
                if len(run) == k and all(norm(s) and s.rstrip("-")[-1].isalpha() for s in inner):
                    word = "".join(norm(n["lyric"]) for n in run)
                    if word in vocab:
                        for n in run[:-1]:
                            n["lyric"] = n["lyric"].rstrip("-") + "-"
                        found.append(word)
                        i += k - 1
                        break
            i += 1
    return found


def main():
    args = sys.argv[1:]
    write = "--write" in args
    ids = [a for a in args if a != "--write"] or sorted(p.stem for p in (ROOT / "web" / "data").glob("[0-9][0-9].json"))
    for nn in ids:
        xml = next((p for p in [ROOT / "scores" / "angepasst" / f"{nn}.musicxml", ROOT / "scores" / f"{nn}.musicxml"] if p.exists()), None)
        if not xml:
            print(f"{nn}: no MusicXML")
            continue
        texts = score_texts(xml)
        data = ROOT / "web" / "data" / f"{nn}.json"
        if data.exists():
            hyphenate(data, texts, write)


if __name__ == "__main__":
    main()
