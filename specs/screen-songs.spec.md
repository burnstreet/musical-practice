---
name: Screen Songs
description: Role and song selection. Artboards Songs.dc.html and SongsDesktop.dc.html, top from design/dialog Main. Download progress, role bar, song rows with markers and badges, voicetrack mode, start.
targets:
  - ../src/app/screens/songs.ts
  - ../src/app/screens/roles.ts
---

# Screen: Rolle und Lied wählen

Lit element `<gu-songs>`. Uses library, history, settings.

Strings:

| id | text |
|---|---|
| listTitle | `Lied zum Üben` |
| legend | `deine Rolle singt mit` |
| progress | `Lädt … {done} von {total} MB` |
| progressDone | hidden |
| progressError | `Download unterbrochen.`, button `Weiterladen` (runs `sync` again) |
| loading | `wird geladen` |
| modeLabel | `Voicetrack` (above the options, names the radio group) |
| modeAll | `Alle Stimmen` / `Alle Stimmen sind zu hören.` |
| modeOthers | `Nur für andere` / `Meine Rolle ist stumm, die anderen Stimmen sind zu hören.` |
| modeBacking | `Nur Playback` / `Nur die Begleitung, keine Stimmen.` |
| start | `Üben starten` |
| settings | `Einstellungen`, short `Einst`; aria `Einstellungen` |

- Top (design/dialog D1): kicker with the build label small below (shell), settings button (icon and `settings` text), then the shared, collapsible role bar `<gu-roles>` (screen-dialog) and the `Lieder` | `Text` switch. The bar offers roles that sing or speak, in library order, multi-select, `aria-pressed`, saved to `settings.roles`.
- The kicker and build label keep one line each. When the full `settings` text would leave them too little room, the button shows the short text; only when even that does not fit do they wrap. Done in CSS (container query), not by measuring. No test covers it (jsdom has no layout); check by hand at 360 px with the production's kicker.
- Progress bar at top while `sync` runs. Hidden when done without error.
- Song rows: number, title, roles of the song as names joined by ` · `. Accent dot when the song has a selected role. Badge `{n} %` from `history.badge` for the current selection, hidden when null. Row not ready: muted, `loading` text, not expandable.
- Tapping a ready row expands it: three mode options (radio, default `settings.mode`), then `start`. One row expanded at a time.
- `start`: saves mode, route `#/practice/{id}`.
  `[@test] ../tests/steps/screen-songs.steps.ts`

```gherkin
Feature: Songs screen
  Scenario: settings button with text
    When the screen renders
    Then the settings button reads "Einstellungen" with aria-label "Einstellungen"

  Scenario: roles that neither sing nor speak are hidden
    Given roles clara (sings) and esel (not sings)
    When the screen renders
    Then a chip "Clara" exists and no chip "Esel"

  Scenario: marker follows selection
    Given song "08" with roles [clara, chor] and song "04" with roles [tom]
    When I select "Clara"
    Then row 8 shows the marker and row 4 does not

  Scenario: badge from history
    Given history badge 86 for song "08" with the selected roles
    When the screen renders
    Then row 8 shows "86 %"

  Scenario: loading row
    Given song "05" not ready
    Then row 5 shows "wird geladen" and does not expand on tap

  Scenario: progress
    Given sync at 30 of 95 MB
    Then "Lädt … 30 von 95 MB" is visible
    When sync finishes without error
    Then the progress bar is hidden

  Scenario: retry an interrupted download
    Given sync at 30 of 95 MB
    When sync ends with an error
    Then "Download unterbrochen." is visible
    When I press "Weiterladen"
    Then sync runs again

  Scenario: start practice
    Given row 8 expanded with "Nur Playback" chosen
    When I press "Üben starten"
    Then settings.mode is "backing" and the route is "#/practice/08"
```
