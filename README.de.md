# Gesangs-Übetool

[English](README.md) · Deutsch

Übe-App für das Ensemble eines Musicals. Wer singt, spielt ein Lied mit oder ohne die gesungenen Stimmen ab, singt mit und sieht live, ob die Tonhöhe zur notierten Melodie der eigenen Rolle passt. Sprechszenen lassen sich mit den Texten der anderen Rollen proben. Läuft als offline-fähige PWA; die Lieder kommen als verschlüsseltes Paket hinter einem gemeinsamen Passwort, so kann die App öffentlich gehostet werden, ohne die Lieder für alle zu öffnen.

**Demo:** *Trial by Jury* (Gilbert & Sullivan), Passwort `trial`: [burnstreet.github.io/trial-by-jury-demo](https://burnstreet.github.io/trial-by-jury-demo/), Content-Repo [trial-by-jury-demo](https://github.com/burnstreet/trial-by-jury-demo).

Die Demo zeigt die Funktionen der App, gebaut aus freien Quellen (Aufnahme von 1949, Karaoke-MIDI). Ihr fehlt ein Teil der Vorbereitung, die eine echte Produktion bekommt, vor allem eine sorgfältige Ausrichtung von Noten und Aufnahme. Das Musical, für das die App gebaut wurde, können wir nicht zeigen: Wir haben keine Rechte, es zu verbreiten.

<p>
<img src="docs/screenshots/menu.png" width="200" alt="Liederliste mit Rollenwahl">
<img src="docs/screenshots/sing.png" width="200" alt="Singen: Notenzeile, Pianorolle und Tonhöhenanzeige">
<img src="docs/screenshots/text-others.png" width="200" alt="Sprechszene: eine andere Rolle spricht">
<img src="docs/screenshots/text-your-turn.png" width="200" alt="Sprechszene: du bist dran">
</p>

*Demo auf dem Handy: Lieder deiner Rolle · Mitsingen · Sprechszene, andere sprechen · du bist dran.*

## Funktionen

- **Die echte Aufnahme, kein MIDI:** Üben mit der Aufnahme des Ensembles; die eigene Stimme ist nur stumm, wo die eigene Rolle singt, die anderen bleiben hörbar.
- **Deine Noten, live:** Notenzeile mit dem Text aller Rollen, Pianorolle mit deiner Tonhöhenlinie, oktavunabhängig, so nutzt jede Stimmlage dasselbe Material.
- **Auswertung, die sagt, was zu üben ist:** Trefferquote, zu hoch / zu tief, Einsätze nach Pausen, je Abschnitt und Phrase, ein Übungstipp, Verlauf über Wochen.
- **In Schritten üben:** Tempo 70–100 % ohne Tonhöhenänderung, Phrase oder Abschnitt wiederholen, nur Begleitung.
- **Sprechszenen:** Die anderen Rollen sprechen ihre Zeilen (vorab erzeugte Sprachausgabe), die App wartet auf deine.
- **Privat und offline:** ein gemeinsames Passwort, alles verschlüsselt, einmal geladen, läuft ohne Netz auf Handy und Rechner, als App installierbar. Keine Konten, nichts wird aufgenommen oder hochgeladen.

## Eine Produktion erstellen

Was man braucht:

- je Lied die Gesamtaufnahme (MP3) und möglichst das Playback ohne Gesang
- die Noten: Vektor-PDF, MusicXML oder Scans; ohne Noten ein Entwurf aus der Aufnahme (MIDI: siehe das Build-Skript der Demo)
- Liedtexte und die Rollenliste (wer singt welche Takte), für Sprechszenen das Skript
- ein privates Content-Repo (Aufbau wie die Demo) und ein öffentliches Site-Repo mit GitHub Pages
- Windows mit PowerShell 7; `./mp.ps1 setup` installiert den Rest

Mensch:

- besorgt die Quellen und die Rechte, sie zu nutzen
- korrigiert die Noten in MuseScore, wo die Erkennung falsch liegt (vor allem bei Scans)
- legt einmal je Lied Form und Rollen fest
- prüft jedes Lied im Editor (`./mp.ps1 serve`) und durch Singen: passen Noten, Aufnahme und Text zusammen
- wählt das Passwort, setzt das Secret `PITCH_PASSWORD`, schaltet Pages ein

KI (Claude Code im Content-Repo, siehe [docs/pipeline.md](docs/pipeline.md)):

- trennt den Gesang ab, bestimmt die Tonhöhe, wandelt Noten um, richtet sie an der Aufnahme aus (Skill `align-song`)
- meldet Notenfehler, die beim Ausrichten auffallen (Takt, Zählzeit, Note)
- schreibt `web/data/`, Phrasen, Skript und Sprachausgabe, und Build-Skripte für ungewöhnliche Quellen (die Demo baut aus MIDI)

Ein Push auf `main` des Content-Repos baut, packt und veröffentlicht die Seite.

## Häufige Befehle

`./mp.ps1 <befehl>` (PowerShell, aus jedem Ordner; `./mp.ps1 help` listet alle). Ist mise installiert, legen alle Befehle dessen Tools in den PATH, so gelten die festgelegten Versionen.

- `setup`: wiederholbar. Installiert [mise](https://mise.jdx.dev) per `scoop`, falls es fehlt, dann die in `mise.toml` festgelegten Tools, `tools/.venv`, die Dev-Abhängigkeiten, `npm ci`, Playwright-Chromium, und ruft `doctor` auf. Ohne mise/scoop nimmt es node/python aus dem PATH.
- `doctor`: eine Zeile je Voraussetzung (mise, node, venv-Python, festgelegte Pakete, node_modules, ffmpeg, Playwright-Chromium); Exit 1, wenn etwas fehlt oder die Version falsch ist
- `dev` / `build` / `preview`: Vite-Dev-Server, Build nach `dist/`, Build ausliefern
- `test` / `pytest` / `e2e`: Vitest (Gherkin aus `specs/*.spec.md`), Python-Tests (pytest-bdd), Playwright
- `lint` / `format`: Biome + Ruff prüfen oder korrigieren
- `precommit [-Full]`: lint, tsc, vitest, pytest (`-Full` zusätzlich e2e); bricht beim ersten Fehler ab
- `pack [args]`: `tools/pack.py` im Content-Root; fragt nach `PITCH_PASSWORD`, wenn nicht gesetzt
- `serve [port]`: der Editor (`tools/serve.py`) mit den Liedern aus dem Content-Root
- `tool <name> [args]`: jedes `tools/<name>.py` im Content-Root

`-Content <pfad>` nennt den Content-Root (ein Produktions-Repo); ohne ihn dieser Ordner. `dev`, `build` und `preview` nehmen dann `production.json` und `public/` der Produktion (Titel, Logo, Icons, Storage-ID).

## Produktionen

Dieses Repo ist die Engine: App, Editor, Tools. Jede Produktion (ein Musical) hat zwei weitere Repos daneben:

- ein privates Content-Repo mit den Liedern im Klartext (`sources/`, `scores/`, `web/data/`), `production.json`, `public/` (Logo, Icons), `salt`, `engine.ref` (Engine-Tag für den Build) und einem kleinen `mp.ps1`, das dieses hier mit `-Content` aufruft;
- ein öffentliches Site-Repo, dessen Branch `gh-pages` nur die gebaute App und das verschlüsselte Paket enthält, gepusht von der CI des Content-Repos.

Veröffentlichen: [docs/pipeline.md](docs/pipeline.md), Abschnitt 7. Entscheidung: `docs/adr/0007-engine-content-site-split.md`.

## Entwicklung

Spec-getrieben, Tests zuerst, größtenteils von Claude Code mit den Skills in `.claude/skills/`.

- **Specs (SDD):** `specs/*.spec.md`, eine je Modul, Fachlogik getrennt von Bildschirmen. Jede enthält ihre Anforderungen und Gherkin-Szenarien; diese Szenarien sind die Abnahmetests und laufen als Tests (Vitest, pytest-bdd). Erst ändert sich die Spec, dann der Code.
- **TDD:** erst ein fehlschlagendes Szenario oder ein Test, dann der kleinste Code, der ihn bestehen lässt (Skills `tdd`, `ponytail`).
- **Domäne:** Begriffe in `GLOSSARY.md`, Entscheidungen als ADRs in `docs/adr/`.
- **Aufgaben:** Markdown-Dateien unter `.scratch/<feature>/` (Skills `to-spec`, `to-tickets`, `implement-spec`).
- **Commits:** `./mp.ps1 setup` aktiviert den Pre-Commit-Hook (husky; `git config core.hooksPath` zeigt dann `.husky/_`). Der Hook führt `./mp.ps1 precommit -Staged` aus; nie mit `--no-verify` überspringen. Vor einem Commit prüfen Review-Agenten die Änderung (Code-Review, Security, simplify). PRs werden ohne Squash gemergt.

## Lizenz

[AGPL-3.0-or-later](LICENSE). Produktionen (Lieder, Noten, Aufnahmen) gehören nicht zu diesem Repo und behalten ihre eigenen Lizenzen.
