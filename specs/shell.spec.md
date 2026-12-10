---
name: Shell
description: App shell. Routing, guards, PWA manifest and service worker, update toast, settings sheet, headphone sheet, install hint, tokens and fonts, persisted preferences.
targets:
  - ../src/app/shell.ts
  - ../src/app/settings.ts
  - ../src/app/sw.ts
  - ../src/app/tokens.css
  - ../src/app/settings-sheet.ts
  - ../src/core/calibration.ts
---

# Shell

Lit root element `<gu-app>`. Routes by hash. German, `lang="de"`.

```ts { .api }
export type Route = '#/start' | '#/songs' | '#/text' | `#/text/${string}` | `#/practice/${string}` | `#/results/${string}`

export interface Settings {
  tolerance: Tolerance            // default 50
  delayMs: number | null          // total scoring delay 0..1500, default null = as reported; applied with pitch.setDelayMs at app start
  headphoneSheetSeen: boolean
  installHintSeen: boolean
  roles: RoleId[]                 // last selection, songs and text
  mode: Mode                      // last voicetrack mode, default 'all'
  micDeviceId: string             // '' = auto (built-in mic)
  tab: 'songs' | 'text'           // last tab of the mode switch, default 'songs'
  dialog: DialogSettings          // text settings, screen-dialog
  dialogPositions: Record<string, DialogPosition>  // last run-through position per role set (roleSetKey: sorted ids joined by ',')
  dialogRepeats: Record<string, Omit<CueRepeat, 'sceneId'>>  // repeat per scene id, same for every role set (screen-dialog)
}
export const settings: { get(): Settings; set(p: Partial<Settings>): void; reset(): void }  // localStorage key "<storageId>.settings" (storageId from the production)
```

## Routing

- Start route shown when vault state is `locked` or `password-changed`. Any other route redirects there.
- Unlocked app start (and any unknown route): the last tab, `#/text` when `settings.tab` is `text` and the library has a script, else songs. Practice and results routes need a ready song, else redirect to songs.
- Results route: only with the live session of that song; otherwise practice of that song.
- Text routes need a script in the library, else songs. A run-through (`#/text/{sceneId}…`) needs the script ready (`library.scriptReady`), else `#/text`.
- `ctx.returnTo`: back target a screen sets before it routes to practice (practice's back button goes there). Routing to anything but practice or results clears it, except routing to `returnTo` itself: the run-through reads it there (screen-dialog, `songPractice`) and clears it.
  `[@test] ../tests/steps/shell.steps.ts`

```gherkin
Feature: Guards
  Scenario: locked goes to start
    Given vault state locked
    When I open "#/songs"
    Then the route is "#/start"

  Scenario: unlocked skips start
    Given vault state unlocked
    When I open "#/start"
    Then the route is "#/songs"

  Scenario: practice needs a ready song
    Given vault unlocked and song "05" not ready
    When I open "#/practice/05"
    Then the route is "#/songs"

  Scenario: start on the last tab
    Given vault unlocked, a script ready and last tab text
    When I open "#/start"
    Then the route is "#/text"

  Scenario: no script, no text
    Given vault unlocked and no script
    When I open "#/text"
    Then the route is "#/songs"

  Scenario: run-through needs a ready script
    Given vault unlocked and a script not ready
    When I open "#/text/s1"
    Then the route is "#/text"

  Scenario: back target kept when routing to it
    Given vault state unlocked
    And returnTo "#/songs"
    When I open "#/practice/05"
    Then the route is "#/songs"
    And returnTo is "#/songs"

  Scenario: back target cleared elsewhere
    Given vault state unlocked
    And returnTo "#/text/s1/g001"
    When I open "#/practice/05"
    Then the route is "#/songs"
    And returnTo is null
```

## PWA

- Production: the build reads `$MP_PRODUCTION/production.json` (`title`, `shortName`, `kicker`, `logoAlt`, `storageId`; `src/production-config.ts`) and takes `public/` (`logo.png`, `icons/icon-{180,192,512}.png`) from the production. Without `MP_PRODUCTION`: title `Musical Practice`, storageId `mp`, the neutral logo and icons in the engine's `public/`.
- Storage per production: IndexedDB database `<storageId>`, localStorage `<storageId>.settings`, sessionStorage `<storageId>.sw-updated`. Productions served from one origin (e.g. two GitHub Pages projects of one account) need different storage ids.
- Web manifest: name and short name from the production (also `apple-mobile-web-app-title` and the page title, the name shown when installed; on each screen the title reads `{heading} · {name}` and focus goes to the screen's heading, see Screens and focus), `display: standalone`, theme and background `#1F5FAB`, icons 180/192/512 from `public/`, all content inside the maskable safe circle (80 % diameter); 192 and 512 also listed with `purpose: maskable`, 180 is the `apple-touch-icon`.
- Service worker precaches app shell (html, js, css, fonts, icons). `content/` never cached by the worker; library handles it.
- Update: new worker installs, waits. On next app launch it activates. Toast `Neue Version geladen` for 4 s at the top (below the safe area; the controls sit at the bottom), build label small below. Never reload or prompt during practice.
- Build label: `Version {version} · {dd.mm HH:MM}`. Version = engine tag at build time (`git describe --tags --always`: `v1.8.0` on the tag, `v1.8.0-3-gabc1234` past it, short commit without tags, `dev` without git). Date = build time, shown in the device's local time. Injected by `vite.config.ts` as `__BUILD__` (`src/build.ts`). Shown small under the kicker on songs and text screens and in the update toast.
  `[@test] ../tests/steps/shell.steps.ts`

```gherkin
Feature: Updates
  Scenario: toast on next launch
    Given a new service worker was installed during the previous run
    When the app launches
    Then the new worker is active and a toast "Neue Version geladen" shows
    And the toast shows the build label

  Scenario: build label format
    Given version "v1.8.0" built at 2026-11-06 09:05 local time
    Then the build label is "Version v1.8.0 · 06.11 09:05"

  Scenario: build label on the overview
    Given vault state unlocked
    When I open "#/songs"
    Then the build label shows under the kicker

  Scenario: no interruption
    Given a practice session running
    When a new service worker finishes installing
    Then no toast, no reload, route unchanged
```

## Screens and focus

- Route change: the page title becomes `{first h1 or h2 of the screen} · {production title}` and that heading takes focus (`tabIndex -1`), so screen readers announce the new screen. Screens that load first (practice, run-through) do this once their content is there.
- Sheets (settings, text settings, headphone, section list) are modal `<dialog>`s (`Modal` in `src/app/sheet.ts`): focus moves in and stays, the page behind is inert. Escape, a tap beside the sheet or the platform closing it (Android back) dismiss it; the headphone sheet counts that as `Weiter` (it is a hint, not a choice). When a sheet closes, focus goes back to where it was.

## Settings sheet

Opened from the gear button on songs and practice screens. Items, top to bottom:

1. `Toleranz`: segmented `Leicht (75 Cent)` / `Normal (50 Cent)` / `Streng (30 Cent)`.
2. `Verzögerung`: slider 0…1500 ms, step 10, value shown as `{n} ms`; while `delayMs` is null it shows the reported sum (round10 of a + b) as `{n} ms (automatisch)`. Moving it sets `delayMs` and `pitch.setDelayMs`. Help text: `Zeit vom Klang im Kopfhörer bis zum Mikrofon, für die Bewertung. Am besten messen lassen.` Read-only below: `Vom Browser gemeldet: Wiedergabe {a} ms · Mikrofon {b} ms` (`engine.latency()`, `pitch.inputLatency()`, rounded; the mic value is 0 until the mic ran).
3. `Verzögerung messen`: button under the measured line, opens the calibration panel (see Latency calibration).
4. `Mikrofon`: select, `Automatisch (eingebautes Mikrofon)` (`micDeviceId` '') plus every audio input by label (`Mikrofon {n}` while labels are hidden before permission). Saves `micDeviceId`; `pitch.setDevice` restarts a running mic on it.
5. `Mikrofon testen`: button starts pitch engine, shows level bar and detected note name, stops on sheet close.
6. `Kopfhörer`: text `Bitte mit Kopfhörern üben, sonst hört das Mikrofon die Aufnahme mit.` and tip `Tipp: Miss für jeden Kopfhörer einmal die Verzögerung (Einstellungen, „Verzögerung messen“). Dann passen Noten und Bewertung zu dem, was du hörst.`
7. `Sperren und Daten löschen`: red button, confirm dialog `Alle Lieder und Ergebnisse werden von diesem Gerät gelöscht. Fortfahren?` with `Löschen` / `Abbrechen`. Opening it puts focus on `Abbrechen`; `Abbrechen` puts it back on the red button. Confirm calls vault.lock, then route start.

`[@test] ../tests/steps/shell.steps.ts`

```gherkin
Feature: Settings
  Scenario: tolerance persists
    When I choose "Streng (30 Cent)"
    Then settings.tolerance is 30 after reload

  Scenario: lock wipes and leaves
    Given unlocked with songs stored
    When I press "Sperren und Daten löschen" and confirm "Löschen"
    Then vault is locked, library has no files, history empty, route is "#/start"

  Scenario: lock cancelled
    When I press "Sperren und Daten löschen" and choose "Abbrechen"
    Then nothing changes
```

## Latency calibration

Measures the delay from a sound in the headphones to its pitch frame, instead of guessing `Verzögerung`. Module `src/core/calibration.ts`: pure detection and statistics plus a small runner; the settings sheet shows the panel.

| id | text |
|---|---|
| calButton | `Verzögerung messen` |
| calHelp | `Sag „ta“ genau mit jedem Klick – oder halte den Kopfhörer ans Mikrofon.` |
| calRunning | `Messung läuft …` |
| calCancel | `Abbrechen` |
| calResult | `Gemessen: {n} ms (±{s} ms)` |
| calFailed | `Nicht eindeutig – bitte nochmal.` |

- Runner: pauses playback, starts the pitch engine with `songTime` = playback AudioContext time (`engine.ctxTime()`), so frame `at` is on the click clock. After a 1 s count-in, 12 clicks (1 kHz, 20 ms) every 1 s; the first 4 are warm-up to find the rhythm and not measured via `engine.click(at)` on the playback context (real output path). Collects frames until 0.5 s after the last click. Cancel or closing the sheet stops pending clicks and the mic; a mic the practice screen had running is restarted with its own clocks.
- Onsets: a frame is an onset when its `rms` exceeds max(4 × quiet floor, 0.01) after at least 80 ms below that threshold. Quiet floor = running average of the frames below the threshold. Resolution = one hop.
- While running: `calRunning`, the mic level bar (as in `Mikrofon testen`, `pitch.level()` every 50 ms) so the user sees the phone hears them, and `calCancel`.
- Matching: each click takes its first onset from 100 ms before to 900 ms after it (Bluetooth delays fit; later would be the next click's); delay = onset `at` − click time. Longer delays only by hand on the slider.
- Result: median of the delays, spread = median absolute deviation. Fewer than 5 of the 8 measured clicks matched or spread over 40 ms: `calFailed`.
- Delay: `delayMs = round10(median)`, clamped to 0…1500. It replaces the reported latencies (they can be far off). Saved, applied with `pitch.setDelayMs`; the slider shows it.
  `[@test] ../tests/steps/calibration.steps.ts`

```gherkin
Feature: Latency calibration
  Scenario: onset after quiet
    Given quiet frames at rms 0.002 until 1.000, loud frames at rms 0.1 until 1.100, quiet until 1.150, loud until 1.200, quiet until 1.300, loud until 1.350
    When I detect onsets
    Then the onsets are 1.000 and 1.300

  Scenario: too faint to count
    Given quiet frames at rms 0.0001 until 1.000, loud frames at rms 0.003 until 1.100
    When I detect onsets
    Then there are no onsets

  Scenario: clicks matched to their first onset
    Given clicks at 1.0, 2.0, 3.0, 4.0 and onsets at 0.95, 1.2, 2.45, 2.6, 4.85
    When I match them
    Then the delays are -0.05, 0.45 and 0.85

  Scenario: median and spread
    Given delays of 100, 110, 120, 130, 140, 500 ms
    Then the result is 125 ms with spread 15 ms

  Scenario: too few clicks
    Given delays of 100, 110, 120, 130 ms
    Then the result is not clear

  Scenario: too noisy
    Given delays of 100, 150, 200, 250, 300 ms
    Then the result is not clear

  Scenario: a human spread still counts
    Given delays of 120, 150, 180, 210, 240 ms
    Then the result is 180 ms with spread 30 ms

  Scenario: delay from the measurement
    Then a measured 156 ms gives delay 160
    And a measured 123 ms gives delay 120
    And a measured -40 ms gives delay 0
    And a measured 1600 ms gives delay 1500
```

## Headphone sheet

- Before the first `play` on a device: sheet with title `Kopfhörer aufsetzen`, text and tip as in settings item 6, checkbox `Nicht mehr anzeigen`, button `Weiter`. Checkbox sets `headphoneSheetSeen`.
  `[@test] ../tests/steps/shell.steps.ts`

```gherkin
Feature: Headphone sheet
  Scenario: shown once
    Given headphoneSheetSeen false
    When I start practice and press "Weiter" with "Nicht mehr anzeigen" checked
    Then playback starts and the sheet never shows again

  Scenario: shown again without checkbox
    Given headphoneSheetSeen false
    When I press "Weiter" without the checkbox
    Then the sheet shows again at the next practice start
```

## Install hint

- iOS Safari in browser tab (not standalone), `installHintSeen` false: card on songs screen: `Zum Startbildschirm hinzufügen, damit die Lieder gespeichert bleiben: Teilen-Symbol, dann „Zum Home-Bildschirm“.` Button `Verstanden` sets the flag.
  `[@test] ../tests/steps/shell.steps.ts`

```gherkin
Feature: Install hint
  Scenario: iOS tab
    Given user agent iOS Safari, not standalone, installHintSeen false
    Then the songs screen shows the install card
    When I press "Verstanden"
    Then the card is gone after reload

  Scenario: Android or standalone
    Given Android Chrome, or iOS standalone
    Then no install card
```

## Tokens and fonts

CSS custom properties in `tokens.css`, from the canvas:

| token | value |
|---|---|
| `--bg` | #1F5FAB |
| `--surface` | #17498C |
| `--line` | #3F78BF |
| `--accent` | #CFE566 |
| `--ink` | #0F2F57 |
| `--text` | #FFFFFF |
| `--muted` | #CFE0F5 |
| `--other` | #BDDEFA |
| `--high` / `--low` | #FFB35C / #8FE3FF (results) |
| `--card` | #FFFFFF (white cards) |
| `--warn` | #FFD166 (missed hint) |
| `--accent-deep` | #B3CB45 (level track on accent) |
| `--font-body` | 'DM Sans', system-ui, sans-serif |
| `--font-display` | 'Fraunces', serif |

Fonts bundled as woff2 (`DM Sans` 400/500/700, `Fraunces` 500/600 opsz 9..144). No Google Fonts request.
Touch targets at least 44 px. Phone width 390 and desktop 1280 layouts per the canvas.
