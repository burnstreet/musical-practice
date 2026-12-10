# Gesangs-Übetool

Practice app for the cast of a musical. A singer rehearses a song against the original recording and learns whether the sung pitch matches the written melody of their role. This glossary names the concepts; specs in `specs/` define behaviour.

## People

**Singer**:
A cast member practising with the app. The only end user.
_Avoid_: User, player, student

**Admin**:
The person who prepares content with the local tools and publishes the bundle.
_Avoid_: Maintainer, editor (that is a tool)

## Productions and tools

**Production**:
One staging of a musical: its songs, script, roles and config (`production.json`, `sources/config.json`), kept in its own private content repo. The engine serves any production.
_Avoid_: Show, project

**Content root**:
The working directory the tools read and write: the production's content repo (`./mp.ps1 -Content <path>`), else the engine folder. Tool paths (`sources/`, `scores/`, `work/`, `web/data/`) are relative to it.

**Builder**:
The Python tools that turn a production's content into a bundle: phrases, sections, completeness check, encryption and packing (`tools/pack.py`).
_Avoid_: Packer (only its last step), compiler

**Editor**:
The Admin's local web tool (`./mp.ps1 serve`, `web/`) for checking and correcting songs (roles, phrase flags, rap, sections) and the script. Saves into `web/data/`, the files the builder packs. Never shipped to singers.
_Avoid_: Viewer, admin app

## Content

**Song**:
One number of the musical, identified by its two-digit id (e.g. `08`). Has a recording, a score and a set of roles.
_Avoid_: Track, piece, title

**Recording**:
The original full mix with all sung voices. Source of the Voices stem. File names use `mix`.
_Avoid_: Demo, voicetrack (that is a playback mode)

**Playback** (source):
The instrumental recording the cast sings to on stage, supplied separately. Source of the Backing stem when it aligns with the Recording.
_Avoid_: Karaoke, minus-one

**Stem**:
One of the two audio tracks the app plays for a song: the **Voices stem** (the Recording) and the **Backing stem** (aligned Playback or separated accompaniment).
_Avoid_: Channel, layer, track

**Score**:
The transcribed melody of a song: notes with pitch, duration, syllable and role, as sung on the Recording.
_Avoid_: Sheet, notation, transcription (as a noun for the artefact)

**Alignment**:
The mapping of every score note onto a start and end second of the Recording.
_Avoid_: Sync, timing, forced alignment

**Note**:
One sung tone of the score with pitch, time span, syllable, role and phrase.
_Avoid_: Tone, event

**Syllable**:
The part of the lyrics sung on one note.
_Avoid_: Lyric, word

**Phrase**:
A run of consecutive notes forming one lyric line. The unit for the Phrase repeat, per-phrase results and the Tip.
_Avoid_: Line, bar group

**Section**:
A named stretch of a song made of whole phrases and bars: a *Strophe* (numbered) or a *Refrain* (each recurrence is its own section). Detected from repeated lyric lines when the content is built, then adjusted by the Admin. Optional per song; shown as segments on the progress bar. Stored as name, start and end second.
_Avoid_: Part, verse, chorus (use the German names Strophe and Refrain for the two kinds)

**Role**:
A character or group of the musical, taken from the global cast list. A role sings, speaks, or both (flags `sings`, `speaks`). Each note and each line belongs to exactly one role. Only roles with notes in some song can be selected for singing.
_Avoid_: Part, voice, character, player

**Role set**:
The roles a singer has selected for the current practice. "My notes" are the notes whose role is in the role set.
_Avoid_: Selection, profile

**Role span**:
A time range of a song in which any role of the role set sings.

**Own span**:
A role span after merging spans separated by a gap shorter than one bar. The unit of the *Einsatz* repeat and of skipping to my previous or next entry. Shown in German as *Einsatz*.
_Avoid_: Solo, voice (the instrumental intro is skipped with *Intro überspringen*, not with an own-span skip)

**Entry**:
A scored note of mine right after a rest (at least a quarter, or a breath at a phrase change). Results judge it on timing (early, on time, late) and approach (from below, straight, from above). Shown in German as *Einsatz nach Pause*. Finer than an Own span: one own span holds several entries when its rests are shorter than a bar.
_Avoid_: Onset (the first voiced frame is the onset; the entry is the note)

**Library**:
The set of songs published in one bundle, with their roles and titles.
_Avoid_: Catalogue, playlist, index

**Bundle**:
The encrypted publication of a library: manifest, library file, note files and stems.
_Avoid_: Package, release (that is the app)

**Manifest**:
The one unencrypted file of a bundle: sizes, opaque ids and the key id. Readable before unlock.

**Complete song**:
A song that has an aligned score with roles and phrases on every note and both stems. Only complete songs are published.
_Avoid_: Valid, finished

## Playing

**Voicetrack**:
The sung voices as heard from the Voices stem. Named after the cast's word for the guide recording.

**Voicetrack mode**:
How the voices are heard while practising: *Alle Stimmen* (all voices), *Nur für andere* (my role spans muted), *Nur Playback* (backing only).
_Avoid_: Stem mode, mute mode, karaoke mode

**Tempo**:
Playback speed as a percentage of the original, pitch unchanged. 100, 90, 80 or 70.
_Avoid_: Speed, rate

**Repeat**:
Playing one range again and again until switched off.
In a song, one kind at a time: *Phrase*, *Abschnitt* (a Section), *Einsatz* (an Own span) or *A–B* (two bar-snapped points the singer sets). The range is fixed when the repeat is switched on; everything outside it is dimmed on screen. The UI heading is *Wiederholen*; "Loop" is kept only as the engine event and method name.
In the text run-through: a range of whole Turns in one scene, set with *Von* and *Bis*, shown as *Wiederholung*.
_Avoid_: Loop, scene loop (as domain nouns)

**Lead-in**:
The run-up before a skip or a Section or Own-span repeat: 3 s before the target, snapped back to the previous bar line, never before 0. Phrase and A–B repeats start exactly at their start.
_Avoid_: Pre-roll, count-in

**Heard time**:
The song position the singer hears now: playing, playback time minus the pitch engine's delay, but not before where play or the last seek started (nothing of it is heard yet); paused, the playback time, so a tapped note is where the marker stands. Staff, piano roll and cents readout draw at heard time; transport and seek use playback time.
_Avoid_: Playhead time

**Ready song**:
A song whose files are stored on the device and can be opened offline.
_Avoid_: Downloaded, cached, available

## Scoring

**Session**:
Everything that happens between opening a song and leaving it. Contains passes.
_Avoid_: Run, attempt, practice

**Pass**:
One stretch of playback from play to pause inside a session, scored as a unit. Shown as *Durchgang n*.
_Avoid_: Run, take, round, attempt

**Entered note**:
A note of the role set that the playhead has crossed during the current pass. Only entered notes are scored. Re-entering a note (repeat, seek back) discards what was sung before.

**Deviation**:
Distance between sung pitch and target pitch in cents, after octave folding. Signed: positive = sharp (*zu hoch*), negative = flat (*zu tief*).
_Avoid_: Error, offset, difference

**Octave folding**:
Moving the sung pitch by whole octaves to the octave nearest the target before comparing. Makes men and women comparable against the same score.
_Avoid_: Octave-independent, octave-agnostic (as nouns)

**Tolerance**:
The deviation, in cents, still counted as a hit. Three levels: *Leicht* 75, *Normal* 50, *Streng* 30.
_Avoid_: Threshold, margin, difficulty

**Hit**:
An entered note the singer sang within tolerance for most of its length. An entered note not sung at all is a miss.
_Avoid_: Correct, success, match

**Hit percentage**:
Hits divided by entered notes of a pass. Shown as *getroffen*.
_Avoid_: Score, accuracy, points

**Tendency**:
Whether a pass was on average sharp, flat or clean. Shown as *Tendenz*.
_Avoid_: Bias, drift

**Sung range**:
Lowest and highest pitch actually sung in a pass, in the singer's real octave. Shown as *Tonumfang*.
_Avoid_: Vocal range, tessitura

**Worst phrase**:
The phrase of a pass with the largest average deviation. Target of the Tip and of the drill action.

**Tip**:
The one coaching sentence after a pass, built from a fixed template around the worst phrase.
_Avoid_: Feedback, advice, hint (that is a UI note)

**Trend**:
Hit percentage of each pass of the current session, in order. Shown as *Durchgänge*.
_Avoid_: Progress, history (that spans sessions)

**Day trend**:
The day sums of one song and role set over the last 7 days, 28 days, or all weeks: hits, tendency, clean entries, sections. One bar per day, per week for all. Shown as *Verlauf*.
_Avoid_: Progress, statistics

**History**:
Stored summaries of past sessions per song and role set on this device.
_Avoid_: Log, stats, record

**Badge**:
The hit percentage of the latest session for a song and role set, shown in the song list.

## Dialog

**Actor**:
A cast member practising the spoken script in the dialog trainer. The same person may be a Singer in the pitch trainer.
_Avoid_: User, speaker (that is a role in the DOCX)

**Script**:
The spoken text of the musical: scenes with lines, directions and song cues in play order. Source `web/data/script.json`.
_Avoid_: Book, libretto, dialog (that is the mode)

**Scene**:
A numbered part of the script, as headed in the DOCX (*Szene n*).

**Item**:
One entry of a scene: a line, a direction or a song cue. Has a stable four-character id.
_Avoid_: Entry, paragraph

**Line**:
An item spoken by one role. Has audio once rendered. Not a Phrase, which is sung.
_Avoid_: Sentence, utterance

**Direction**:
A stage direction item. Shown, never spoken.
_Avoid_: Instruction, note

**Inline direction**:
A stage direction inside a line's text, written `[…]`. Shown within the line, never spoken; the OpenAI TTS engines get it as a hint how to speak the line.
_Avoid_: Aside, bracket

**Song cue**:
An item that marks where a song sits in the script. Links to the song in the pitch trainer.

**TTS voice**:
The synthetic voice that speaks a role's lines, set per role in the production config (engine and its settings, e.g. XTTS speaker or OpenAI voice and instructions).
_Avoid_: Voice (alone; voices are the sung Voicetrack)

**Turn**:
The unit the cue engine moves through: one item, or a run of consecutive lines of the actor's roles. The actor's turn waits for the actor.
_Avoid_: Step, cue

**Silence time**:
How long the actor must be quiet after speaking before the next turn starts. Shown as *Pause bis weiter*.
_Avoid_: Timeout (the hard timeout is the separate fallback)

**Vorsprechen**:
Playing the actor's own line with its TTS voice on request.
_Avoid_: Hint, prompt (in UI text)

## Access

**Unlock**:
Entering the shared password on a device once, which makes the library readable there.
_Avoid_: Login, sign in, authenticate

**Lock**:
Removing the key, all songs and the history from a device.
_Avoid_: Logout, reset, sign out

**Key id**:
A short identifier of the current password in the manifest. A changed key id tells a device that the password changed.
