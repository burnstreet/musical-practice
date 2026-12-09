"""Draft score from a recording, for songs without sheet music: the pitch track (work/pitch/<id>.json from
extract_pitch or extract_pitch_nn) as notes quantized to a constant-tempo 8th grid, snapped to the major scale of the key.

Writes scores/<id>.musicxml and work/score/<id>_score.json for correcting in MuseScore.
Usage (content root): python tools/audio_to_score.py <id> <mix.mp3> [--bpm N] [--beats 4] [--title T]
Tempo: librosa beat track, refined to the bpm/offset where the note onsets sit best on the 8th grid.
"""

import argparse
import json
from pathlib import Path

import librosa
import numpy as np
from music import hz_to_midi
from music21 import analysis, clef, key, metadata, meter, note, stream, tempo

ap = argparse.ArgumentParser()
ap.add_argument("id")
ap.add_argument("mix")
ap.add_argument("--bpm", type=float)
ap.add_argument("--beats", type=int, default=4)
ap.add_argument("--title")
a = ap.parse_args()
repo = Path.cwd()  # content root (mp.ps1 -Content sets the working directory)
track = json.loads((repo / "work" / "pitch" / f"{a.id}.json").read_text(encoding="utf-8"))["pitch"]
t = np.array([f[0] for f in track])
hz = np.array([f[1] if f[1] else np.nan for f in track], dtype=float)
st = hz_to_midi(hz)
ok = ~np.isnan(st)
frac = st[ok] - np.round(st[ok])
tuning = float(np.angle(np.mean(np.exp(2j * np.pi * frac))) / (2 * np.pi))  # circular mean of the fractional semitone
st = st - tuning
print(f"tuning {tuning * 100:+.0f} cents")
# median-smooth over ~90 ms, then runs of one semitone; short runs join the longer neighbour
sm = np.full_like(st, np.nan)
W = 4
for i in np.flatnonzero(ok):
    win = st[max(0, i - W) : i + W + 1]
    sm[i] = np.nanmedian(win)
q = np.where(np.isnan(sm), -1, np.round(sm)).astype(int)
runs, i = [], 0
while i < len(q):
    j = i
    while j < len(q) and q[j] == q[i]:
        j += 1
    runs.append([q[i], t[i], t[j - 1] + 0.01])
    i = j
MIN = 0.14
changed = True
while changed:
    changed = False
    for k, r in enumerate(runs):
        if r[2] - r[1] < MIN and len(runs) > 1:
            if r[0] == -1:  # a short unvoiced gap inside a note: close it when both sides agree
                if 0 < k < len(runs) - 1 and runs[k - 1][0] == runs[k + 1][0] and r[2] - r[1] < 0.12:
                    runs[k - 1][2] = runs[k + 1][2]
                    del runs[k : k + 2]
                    changed = True
                    break
                continue
            nb = [x for x in (k - 1, k + 1) if 0 <= x < len(runs) and runs[x][0] != -1]
            if nb:
                x = max(nb, key=lambda x: runs[x][2] - runs[x][1])
                runs[x][1], runs[x][2] = min(runs[x][1], r[1]), max(runs[x][2], r[2])
            del runs[k]
            changed = True
            break
    merged = []
    for r in runs:
        if merged and merged[-1][0] == r[0]:
            merged[-1][2] = r[2]
        else:
            merged.append(r)
    if len(merged) != len(runs):
        runs, changed = merged, True
notes = [{"start": float(s), "end": float(e), "midi": int(m)} for m, s, e in runs if m != -1 and e - s >= MIN]
print(len(notes), "notes after smoothing")

y, sr = librosa.load(a.mix, sr=22050, mono=True)
est = float(np.atleast_1d(librosa.beat.beat_track(y=y, sr=sr)[0])[0])
while est < 70:
    est *= 2
while est > 150:
    est /= 2
hint = a.bpm or est
onsets = np.array([n["start"] for n in notes])


def cost(bpm, off):
    eighth = 30 / bpm
    r = ((onsets - off) / eighth) % 1.0
    r = np.minimum(r, 1 - r)
    return float(np.mean(np.minimum(r, 0.25)))


best = min(
    ((cost(b, o), b, o) for b in np.arange(hint * 0.92, hint * 1.08, 0.1) for o in np.arange(0, 60 / hint, 0.01)), key=lambda t: t[0]
)
_, bpm, off = best
bpm = round(float(bpm), 1)
eighth = 30 / bpm
print(f"beat track {est:.1f}, hint {hint:.1f}, grid {bpm} bpm, offset {off:.2f}s, onset misfit {best[0]:.3f} of an 8th")

beats = a.beats
bar_eighths = beats * 2
grid = []  # (start eighth, length in eighths, midi)
cursor = 0
for n in notes:
    s = round((n["start"] - off) / eighth)
    e = max(s + 1, round((n["end"] - off) / eighth))
    s = max(s, cursor)  # no overlap, no going back
    e = max(e, s + 1)
    grid.append((s, e - s, n["midi"]))
    cursor = e
first_bar = min(0, grid[0][0] // bar_eighths)  # notes before the first full bar stay in bar 0
shift = -first_bar * bar_eighths
part = stream.Part()
pitches = stream.Stream([note.Note(m) for _, _, m in grid])
k = analysis.discrete.KrumhanslSchmuckler().getSolution(pitches)
# key signature = the one whose scale holds most notes (the Krumhansl guess alone drifts on noisy pitch tracks)
MAJOR_PCS = {0, 2, 4, 5, 7, 9, 11}
mids = np.array([m for _, _, m in grid])
weights = np.array([ln for _, ln, _ in grid])
fifths = max(range(-6, 7), key=lambda f: float(weights[[((m - (f * 7) % 12) % 12) in MAJOR_PCS for m in mids]].sum()))
if k.sharps != fifths:
    k = key.KeySignature(fifths).asKey("major")
# assumes a diatonic song: pull out-of-scale notes (pitch-track noise) to the nearest scale tone, then join equal neighbours
scale = {(f_ + (fifths * 7) % 12) % 12 for f_ in MAJOR_PCS}
snapped, prev = [], None
for s, ln, m in grid:
    if m % 12 not in scale:
        near = sorted((d for d in (-1, 1, -2, 2) if (m + d) % 12 in scale), key=lambda d: (abs(d), prev is not None and (m + d) != prev))
        m += near[0]
    if snapped and snapped[-1][2] == m and snapped[-1][0] + snapped[-1][1] == s:
        snapped[-1] = (snapped[-1][0], snapped[-1][1] + ln, m)
    else:
        snapped.append((s, ln, m))
    prev = m
print(f"snapped to scale: {len(grid)} -> {len(snapped)} notes")
grid = snapped
part.insert(
    0, clef.Treble8vbClef() if min(m for *_, m in grid) < 55 else clef.TrebleClef()
)  # always treble; 8vb keeps low men's voices on the staff
part.insert(0, key.Key(k.tonic.name, k.mode))
part.insert(0, meter.TimeSignature(f"{beats}/4"))
part.insert(0, tempo.MetronomeMark(number=bpm))
out = []
for s, ln, m in grid:
    s += shift
    el = note.Note(m, quarterLength=ln / 2)
    wrong = "flat" if k.sharps >= 0 else "sharp"
    if el.pitch.accidental is not None and el.pitch.accidental.name == wrong:
        el.pitch = el.pitch.getEnharmonic()  # spell with the key's accidentals
    part.insert(s / 2, el)
    out.append(
        {
            "bar": s // bar_eighths,
            "beat": (s % bar_eighths) / 2,
            "dur": ln / 2,
            "midi": m,
            "name": note.Note(m).nameWithOctave,
            "lyric": None,
            "section": None,
        }
    )
part.makeMeasures(inPlace=True)
part.makeTies(inPlace=True)
for n in part.recurse().notes:  # midi-built pitches carry an explicit natural; drop it so only needed naturals are shown
    if n.pitch.accidental is not None and n.pitch.accidental.name == "natural":
        n.pitch.accidental = None
part.makeAccidentals(
    inPlace=True, cautionaryPitchClass=False, cautionaryAll=False, overrideStatus=True
)  # no naturals the key already implies
part.makeRests(fillGaps=True, inPlace=True)
score = stream.Score()
score.insert(0, metadata.Metadata(title=a.title or a.id))
score.insert(0, part)
score.write("musicxml", fp=str(repo / "scores" / f"{a.id}.musicxml"))
(repo / "work" / "score").mkdir(parents=True, exist_ok=True)
(repo / "work" / "score" / f"{a.id}_score.json").write_text(
    json.dumps(
        {"key": f"{k.tonic.name}{'m' if k.mode == 'minor' else ''}", "bpm": bpm, "beats_per_bar": beats, "notes": out}, ensure_ascii=False
    ),
    encoding="utf-8",
)
measures = len(part.getElementsByClass(stream.Measure))
print(f"{a.id}: {len(out)} notes, key {k}, {measures} measures, range {min(m for *_, m in grid)}-{max(m for *_, m in grid)}")
