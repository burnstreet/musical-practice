# Pipeline: from recording and score to the practice site

English · [Deutsch](pipeline.md)

A production's songs live in their own private repo (the content root,
`<production>-content` next to this repo). All commands run there; its `mp.ps1`
forwards to the engine's `mp.ps1` and sets the content root as working directory:

```
./mp.ps1 tool <script> ...
```

## Folders

| Folder | Content | Git |
|---|---|---|
| `sources/audio/Musik`, `sources/audio/Playback` | full mix and playback as MP3, file name starts with `NN ` | production |
| `sources/text/` | lyrics (docx), sheet music (pdf), optional `NN_words.txt` (words of several syllables when the lyric sheet is only an image; for `hyphenate_lyrics`) | production |
| `scores/` | transcriptions: `NN.abc` (first draft by hand), `NN.musicxml` (for MuseScore), `angepasst/NN.musicxml` (corrected in MuseScore, wins) | production |
| `work/` | intermediates: `decoded/`, `subtracted/`, `pitch/`, `score/`, `edits/` | production, ignored |
| `web/data/` | what the editor loads: `NN.json` (one song per entry in `sources/config.json`), `NN_*.mp3`, `NN_spec.png` | production |
| `tools/` | scripts | engine |
| `web/` | editor | engine |

Everything under `sources/`, `scores/` and the derived data in `web/data/` is
copyrighted: it lives only in the private production repo, public only encrypted
(ADR 0006, 0007).

## 1. Audio: getting the vocals out of the mix

### 1a. Check the alignment

```
./mp.ps1 tool align_check          # all songs
./mp.ps1 tool align_check 12 13    # only these
```

Decodes to `work/decoded/NN_mix.wav` and `NN_pb.wav`, finds the sample offset by
cross-correlation, checks drift and residual energy, writes
`work/align_report.json`.

### 1b. Subtraction (only with a clean alignment)

```
./mp.ps1 tool subtract_vocals NN
```

Subtracts the playback from the mix with per-frequency gain. Result
`work/subtracted/NN_vocals.wav` and `NN_backing.wav`. For songs whose playback
does not align cleanly or is missing, use Demucs instead (CPU, a multiple of the
song's length; in the song config `backing: demucs`):

```
demucs -n htdemucs --two-stems vocals -o work/demucs "sources\audio\Musik\NN ....mp3"
```

`setup` does not install Demucs (it pulls in torch); install it once on its own,
e.g. `pipx install demucs`. Result `work/demucs/htdemucs/<name>/vocals.wav` and
`no_vocals.wav`; encode these in 1c instead of the `work\subtracted\` files.

### 1c. MP3s for the site

```
ffmpeg -i "sources\audio\Musik\NN ....mp3" -ac 1 -b:a 128k web\data\NN_mix.mp3
ffmpeg -i work\subtracted\NN_vocals.wav  -b:a 128k web\data\NN_vocals.mp3
ffmpeg -i work\subtracted\NN_backing.wav -b:a 128k web\data\NN_no_vocals.mp3
```

`pack` takes exactly these files: `NN_mix.mp3` as voices, `NN_no_vocals.mp3` as
backing (song with `backing: demucs`). The backing must be as long as the mix
(±20 ms); Demucs stems are a little longer, so trim with `-t <mix duration>`
when encoding.

## 2. Pitch of the vocals

Two trackers, same output (`work/pitch/<id>.json` plus a check image `.png`,
10 ms grid):

```
# neural trackers, recommended (CREPE more accurate, FCPE faster)
./mp.ps1 tool extract_pitch_nn NN work\subtracted\NN_vocals.wav "Title" ^
    --method crepe --audio NN_mix.mp3 --stem-file vocals=NN_vocals.mp3 --stem-file no_vocals=NN_no_vocals.mp3 ^
    --mix work\decoded\NN_mix.wav --fmin E2 --highpass 90 --fold-octaves

# classic (pYIN), same options without --method/--fold-octaves
./mp.ps1 tool extract_pitch NN work\subtracted\NN_vocals.wav "Title" ...
```

Important options:

- `--mix` and `--leak-gate-db` (default −10): frames where the vocals stem is
  weak against the mix count as silent. Needed because the subtraction leaves
  instrument residue.
- `--fmin`, `--highpass`: suppress bass drones in the residue.
- `--fold-octaves`: a duet in octaves (man/woman) is folded onto one line.
- `--audio`, `--stem-file`: which MP3s the site offers.

The output JSON is the file the site loads (fields `pitch`, `notes`, `audio`,
`stems`, `hop_s`). Without a score, `notes` are the automatically segmented
tones; the site is usable with that, but imprecise.

## 3. Making the score

The target is always the score JSON (`work/score/NN_score.json`): a list of notes
with `bar`, `beat`, `dur` (in quarters), `midi`, `name`, optionally `lyric`,
`section`, `role`. Four ways there:

### 3a. Vector PDF (Finale/Maestro font)

```
./mp.ps1 tool score_from_pdf "sources\text\NN ....pdf" work\score\NN_score.json --key-flats 1
```

Reads noteheads, beams, ties, bar lines and lyric syllables straight from the
PDF glyphs. Prints the beats per bar; a bar that does not add up to 4 is a parse
error. Works only for PDFs with vector notes, not for scans.

### 3b. Scans (JPG in the docx)

For scanned sheets at 60 dpi there is no automatic way of usable quality.
Steps:

1. Extract the images from the docx (`word/media/`, it is a ZIP) to `work/docx_media/`.
2. Write the melody by hand as ABC in `scores/NN.abc` (first draft, no lyrics):

   ```
   T: Title
   K: G
   M: 4/4
   L: 1/4
   Q: 100
   %% section Refrain
   G A B c | d2 B G | A/2 B/2 c B A | G4 |
   %% section Strophe
   ...
   ```

   Supported: notes `A-G`/`a-g`, octaves `,` `'`, accidentals `^ _ =`,
   durations `2`, `/2`, `3/2`, ties `-`, rests `z`, bar lines,
   `%% section NAME` for sections that occur several times in the recording.

3. Convert: `./mp.ps1 tool abc_to_score scores\NN.abc work\score\NN_score.json`
4. Correct in MuseScore, see 3c.

Alternative for better scans (≥ 300 dpi): Audiveris (open source OMR) produces
MusicXML that 3c reads directly.

### 3c. MuseScore (correction loop)

```
# score JSON -> MusicXML for editing
./mp.ps1 tool score_to_musicxml work\score\NN_score.json scores\NN.musicxml --key G --title "..." --bpm 100

# open in MuseScore, correct, enter lyrics, export as MusicXML, then back:
./mp.ps1 tool score_from_musicxml scores\NN.musicxml work\score\NN_score.json
```

The import takes the first part and, in chords, the highest note, merges ties
and reads staff text / rehearsal marks as section names (`section`). Every note
keeps its MuseScore voice (`voice`); a rest is dropped while another voice
sings. `--roles 1=lena,2=chor` sets `role` from the voice (role ids from
`sources/config.json`). Notes are coloured by role when the score JSON holds
`role` and `roles` (see 5).

Verses as lyric lines (verse 1, 2, … in MuseScore) end up per note in `lyrics`;
the alignment gives the n-th occurrence of a section verse n (the last one
repeats, e.g. a final refrain). Tied notes stay single notes, as written (also
across the bar line); the first gets `tie: true`, scoring counts the chain as
one note. A note with a slur gets `slur: true`. For both, the staff draws an arc
to the next note of the same role. Rap as slash noteheads (MuseScore: notehead
"slash") becomes `spoken: true`: shown in the app with rhythm and syllable,
never scored. In the editor the "Rap" button sets or clears the flag for the
selected notes.

### 3d. No sheet music: draft from the recording

```
./mp.ps1 tool audio_to_score NN "sources\audio\Musik\NN ....mp3" --beats 4 --title "..."
```

Needs `work/pitch/NN.json` (step 2). Quantizes the pitch track to an 8th grid at
a fixed tempo (beat tracking, `--bpm` as a hint), finds the key and pulls
out-of-scale notes onto the major scale. Writes `scores/NN.musicxml` and
`work/score/NN_score.json`; then correct in MuseScore (3c).

## 4. Aligning the score to the recording

```
./mp.ps1 tool align_score work\score\NN_score.json work\pitch\NN.json work\pitch\NN_aligned.json ^
    --bpm 100 --repeat-bars 9-12 --passes 2 --snap
```

Subsequence DTW, octave-independent. Each section (`section`) is searched as
often as it occurs in the recording (`--passes`), as long as the mean cost stays
below `--max-cost` (0.3). `--repeat-bars` for repeats within a section.
`--form "Refrain:lena,Strophe,Refrain:chor"` names the sections in sung order,
optionally with a role per block; it replaces `--passes` and stops when the
blocks are found in another order. `--snap` replaces the note value with the
sung tone where they differ clearly (field `score_midi` is kept). The output
prints cost and implied tempo per pass:

- cost ≈ 0.10, same tempo in all passes: the score is right.
- cost 0.2–0.3: draft with errors, fix in MuseScore.

If a section also finds blocks of another one (verse eats refrain), lower
`--max-cost` until every block lands at the right section. `--grid` puts every
pass on the score tempo (`--bpm`), anchored at the median of the DTW times; for
playbacks with a fixed tempo, when DTW sets phrase starts too late.

Spoken notes (rap) have no pitch: they cost the same against every audio frame,
the sung notes around them pin them down. `--snap` skips them, and `--grid`
anchors only on sung notes. A section of rap alone cannot be found this way:
align songs with rap as one block (score written out, no section names) with
`--grid`.

Check image: `./mp.ps1 tool plot_aligned work\pitch\NN_aligned.json work\pitch\NN_aligned.png 20 40`
(blue score, red snapped, orange vocals).

## 5. Roles (who sings what)

In the score JSON, `role` per note and `roles` at the top with bar ranges, e.g.:

```json
"roles": [{"name": "Lena", "bars": [0, 7]}, {"name": "Chor", "bars": [8, 15]}, {"name": "Schaffner", "bars": [16, 19]}]
```

The alignment passes `role` through; site and MusicXML colour by it.

## 6. Spectrogram

```
./mp.ps1 tool spectrogram work\subtracted\NN_vocals.wav web\data\NN_spec.png --json web\data\NN.json --range-db 35
```

Renders the vocals stem on the semitone grid as PNG and adds `spec` to the
named song JSONs.

## 7. Publishing to the site

Flow: phrases → commit in the production repo → push. What gets packed is what
the editor shows and saves (`web/data/`); there is no separate pack copy.

1. Assign phrases (rewrites `web/data/NN.json`): `./mp.ps1 tool phrases NN`
   - `pack` detects sections (refrain, verses) itself from the phrases.
     `./mp.ps1 tool sections NN` stores them in `web/data/NN.json` when they are
     to be edited in the editor; stored sections win.
   - Add word hyphens ("Nie-" "mand") from the MusicXML without aligning again
     (editor corrections stay): `./mp.ps1 tool hyphenate_lyrics [--write] [NN ...]`.
     Without `--write` only a report. Where the score has no hyphens, it uses the
     words of the lyrics DOCX and of `sources/text/NN_words.txt`.
2. Commit the changed `web/data/` in the production repo.
3. Push to `main` of the production repo. Its workflow checks out the engine at
   the version in `engine.ref`, builds with `MP_PRODUCTION` (title, logo, icons,
   `storageId`), packs with the Actions secret `PITCH_PASSWORD` and the committed
   `salt` and pushes `dist/` to the `gh-pages` branch of the public site repo
   (ADR 0007).

Pack locally to check (password is prompted, never stored):
`./mp.ps1 pack --out <folder> --strict`. Options: `--strict` (incomplete songs
abort), `--new-salt` (new salt, all users must unlock again; then replace `salt`
in the production repo). Incomplete songs go to `report.txt` and are not packed.

View locally: `./mp.ps1 serve` → http://localhost:8765/
(song list and titles from `sources/config.json`, range requests, saves note
changes from edit mode to `web/data/<id>.json`, with a timestamped copy in
`work/edits/`).

## 8. Script (spoken scenes)

For the dialog trainer: the spoken lines per role, with audio.

1. Once, from the script DOCX: `./mp.ps1 tool script_parse "sources\text\....docx"`
   writes `web/data/script.json` (scenes, song cues, speakers, stage directions
   by colour: `--direction-colors`, `--song-color`) and prints a report.
   `--force` overwrites an existing script. Rules: `specs/script-parser.spec.md`.
2. In the editor (`./mp.ps1 serve`, view "Skript") correct lines, speakers and
   stage directions.
3. Speech per line with the voice of its role (engine and voice per role in
   `sources/config.json`): `./mp.ps1 tool script_render`. XTTS-v2 runs locally on
   the GPU (once `./mp.ps1 setup -Tts`), OpenAI needs `OPENAI_API_KEY`. Renders
   only lines without audio (file name = hash of the line) and deletes orphaned
   MP3s; `--test` makes a sample per role in `work/voice-test/`. Never in CI.
   Rules: `specs/tts-renderer.spec.md`.

`pack` packs `script.json` and `web/data/script/` along.

## Full run for a new song with a score PDF

```
./mp.ps1 tool align_check NN
./mp.ps1 tool subtract_vocals NN
ffmpeg ... (1c)
./mp.ps1 tool extract_pitch_nn NN work\subtracted\NN_vocals.wav "Title" --method crepe --audio NN_mix.mp3 --stem-file vocals=NN_vocals.mp3 --stem-file no_vocals=NN_no_vocals.mp3 --mix work\decoded\NN_mix.wav
./mp.ps1 tool score_from_pdf <pdf> work\score\NN_score.json --key-flats N       (or abc_to_score / score_from_musicxml / audio_to_score)
./mp.ps1 tool align_score work\score\NN_score.json work\pitch\NN.json work\pitch\NN_aligned.json --bpm B --passes P --snap
./mp.ps1 tool spectrogram work\subtracted\NN_vocals.wav web\data\NN_spec.png --json web\data\NN.json --range-db 35
```
