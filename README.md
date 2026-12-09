# Gesangs-Übetool

English · [Deutsch](README.de.md)

Practice app for the cast of a musical. A singer plays a song with or without the sung voices, sings along and sees live whether the pitch matches the written melody of their role. Spoken scenes can be rehearsed against the other roles' lines. Runs as an offline-capable PWA; the songs ship as an encrypted bundle behind a shared password, so the app can be hosted publicly without opening the songs to everyone.

**Demo:** *Trial by Jury* (Gilbert & Sullivan), password `trial`: [burnstreet.github.io/trial-by-jury-demo](https://burnstreet.github.io/trial-by-jury-demo/), content repo [trial-by-jury-demo](https://github.com/burnstreet/trial-by-jury-demo).

The demo shows the app's features, built from free sources (1949 recording, karaoke MIDI). It lacks some of the preparation a real production gets, above all a careful alignment of notes and recording. The musical this app was built for cannot be shown: we have no rights to distribute it.

<p>
<img src="docs/screenshots/menu.png" width="200" alt="Song list with role selection">
<img src="docs/screenshots/sing.png" width="200" alt="Singing: staff, piano roll and pitch meter">
<img src="docs/screenshots/text-others.png" width="200" alt="Spoken scene: another role speaks">
<img src="docs/screenshots/text-your-turn.png" width="200" alt="Spoken scene: your turn">
</p>

*Demo on a phone: songs for your role · singing along · spoken scene, others speak · your turn.*

## Features

- **The real recording, not MIDI:** practise against the cast recording; your own voice muted only where your role sings, the others stay.
- **Your notes, live:** staff with lyrics of all roles, piano roll with your pitch line, octave-independent, so every voice uses the same material.
- **Feedback that says what to drill:** hit rate, too high / too low, entries after rests, per section and phrase, one coaching sentence, trend over weeks.
- **Practise in steps:** tempo 70–100 % without pitch change, loop a phrase or section, backing only.
- **Spoken scenes:** the other roles speak their lines (pre-rendered TTS), the app waits for yours.
- **Private and offline:** one shared password, everything encrypted, downloaded once, works without network on phone and desktop, installable as an app. No accounts, nothing recorded or uploaded.

## Making a production

You need:

- per song the full recording (MP3) and ideally the playback without vocals
- the score: vector PDF, MusicXML or scans; without one, a draft from the recording (MIDI: see the demo's build script)
- lyrics and the role list (who sings which bars), for spoken scenes the script
- a private content repo (copy the demo's layout) and a public site repo with GitHub Pages
- Windows with PowerShell 7; `./mp.ps1 setup` installs the rest

Human:

- gets the sources and the rights to use them
- fixes the score in MuseScore where the transcription is wrong (scans need it most)
- names each song's form and roles once
- checks every song in the editor (`./mp.ps1 serve`) and by singing it - for alignment of notes and audio & text
- picks the password, sets the `PITCH_PASSWORD` secret, enables Pages

AI (Claude Code in the content repo, see [docs/pipeline.en.md](docs/pipeline.en.md)):

- separates vocals, extracts pitch, converts scores, aligns them to the recording (`align-song` skill)
- reports score errors it finds through the alignment (bar, beat, note)
- writes `web/data/`, phrases, script and spoken lines, and the build scripts for odd sources (the demo builds from MIDI)

A push to the content repo's `main` builds, packs and publishes the site.

## Common tasks

`./mp.ps1 <command>` (PowerShell, any cwd; `./mp.ps1 help` lists all). All commands put the mise tools on PATH when mise is installed, so the pinned versions are used.

- `setup`: idempotent. Installs [mise](https://mise.jdx.dev) via `scoop` if missing, then the tools pinned in `mise.toml`, `tools/.venv`, dev requirements, `npm ci`, Playwright chromium, and runs `doctor`. Without mise/scoop it uses node/python from PATH.
- `doctor`: one line per prerequisite (mise, node, venv python, pinned requirements, node_modules, ffmpeg, Playwright chromium); exit 1 if any is missing or has the wrong version
- `dev` / `build` / `preview`: Vite dev server, build to `dist/`, serve the build
- `test` / `pytest` / `e2e`: Vitest (Gherkin from `specs/*.spec.md`), Python tests (pytest-bdd), Playwright
- `lint` / `format`: Biome + Ruff check, or fix
- `precommit [-Full]`: lint, tsc, vitest, pytest (`-Full` adds e2e); stops at the first failure
- `pack [args]`: `tools/pack.py` in the content root; prompts for `PITCH_PASSWORD` if unset
- `serve [port]`: the editor (`tools/serve.py`) with song data from the content root
- `tool <name> [args]`: any `tools/<name>.py` in the content root

`-Content <path>` names the content root (a production repo); without it, this folder. `dev`, `build` and `preview` then use the production's `production.json` and `public/` (title, logo, icons, storage id).

## Productions

This repo is the engine: app, editor, tools. Each production (a musical) has two more repos next to it:

- a private content repo with the songs in plain text (`sources/`, `scores/`, `web/data/`), `production.json`, `public/` (logo, icons), `salt`, `engine.ref` (engine tag to build with) and a small `mp.ps1` that calls this one with `-Content`;
- a public site repo whose `gh-pages` branch holds only the built app and the encrypted bundle, pushed by the content repo's CI.

Publishing: [docs/pipeline.en.md](docs/pipeline.en.md), section 7. Decision: `docs/adr/0007-engine-content-site-split.md`.

## Development

Spec-driven, test-first, mostly done by Claude Code with the skills in `.claude/skills/`.

- **Specs (SDD):** `specs/*.spec.md`, one per module, business logic apart from screens. Each holds its requirements and Gherkin scenarios; those scenarios are the acceptance tests and run as tests (Vitest, pytest-bdd). A spec changes before the code does.
- **TDD:** failing scenario or test first, then the smallest code that passes (`tdd`, `ponytail` skills).
- **Domain:** terms in `GLOSSARY.md`, decisions as ADRs in `docs/adr/`.
- **Work items:** markdown files under `.scratch/<feature>/` (`to-spec`, `to-tickets`, `implement-spec` skills).
- **Commits:** `./mp.ps1 setup` activates the pre-commit hook (husky; `git config core.hooksPath` then shows `.husky/_`). The hook runs `./mp.ps1 precommit -Staged`; never skip it with `--no-verify`. Before a commit, review agents check the change (code review, security, simplify). PRs merge without squash.

## License

[AGPL-3.0-or-later](LICENSE). Productions (songs, scores, recordings) are not part of this repo and keep their own licenses.
