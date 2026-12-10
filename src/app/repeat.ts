import type { Range } from '../core/audio-engine'
import { joinSyllables, type Phrase, type RoleId, roleSpans, type Section, type Song, type Span, splitHyphen } from '../core/content'

/** Song seconds as `m:ss`. */
export const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`

/** Bar number (from 1) of song time `t`: the last bar line at or before it. */
export const barAt = (bars: number[], t: number) => Math.max(1, bars.filter((b) => b <= t + 0.001).length)

/** First words sung in section `s`: of my roles when they sing there, else of the role singing first (roles never mix). */
export function sectionWords(song: Pick<Song, 'notes'>, roles: RoleId[], s: Span, words = 6): string {
  const inside = song.notes.filter((n) => n.start >= s.start && n.start < s.end && n.syllable)
  const role = inside.find((n) => roles.includes(n.role))?.role ?? inside[0]?.role
  const before = song.notes.findLast((n) => n.role === role && n.start < s.start && !!n.syllable)
  const cut = before ? splitHyphen(before.syllable).hyphen : false // the section starts inside a word: leave its rest out
  const all = joinSyllables(inside.filter((n) => n.role === role).map((n) => n.syllable))
    .split(' ')
    .filter(Boolean)
    .slice(cut ? 1 : 0)
  return all.length > words ? `${all.slice(0, words).join(' ')} …` : all.join(' ')
}

/** Repeat selector state of the practice screen. */
export type RepeatKind = 'off' | 'phrase' | 'section' | 'einsatz' | 'ab'

/** What the screen keeps in the live session while it is away (back from results): the engine only holds the range. */
export interface RepeatState {
  kind: RepeatKind
  section: Section | null
  pointA: number | null
}

/** Length of the bar that holds `t` (the last bar uses the one before it). */
function barLength(bars: number[], t: number): number {
  const i = Math.max(0, bars.filter((b) => b <= t).length - 1)
  return i + 1 < bars.length ? bars[i + 1] - bars[i] : i > 0 ? bars[i] - bars[i - 1] : Infinity
}

/** Role spans of my roles, merged when the gap between two is below one bar (the bar that holds the gap start). For skip and the Einsatz repeat. */
export function ownSpans(song: Pick<Song, 'bars' | 'notes'>, roles: RoleId[]): Span[] {
  const merged: Span[] = []
  for (const s of roleSpans(song.notes, roles)) {
    const last = merged.at(-1)
    if (last && s.start - last.end < barLength(song.bars, last.end)) last.end = Math.max(last.end, s.end)
    else merged.push({ ...s })
  }
  return merged
}

/** Index of the bar line nearest to `t` (0 without bars). */
export function nearestBar(bars: number[], t: number): number {
  return bars.reduce((best, b, i) => (Math.abs(b - t) < Math.abs(bars[best] - t) ? i : best), 0)
}

/** The bar line nearest to `t`. */
export function snapToBar(bars: number[], t: number): number {
  return bars[nearestBar(bars, t)] ?? 0
}

/** Phrase repeat range: exactly the phrase, no lead-in. */
export const rangeOfPhrase = (p: Phrase): Range => ({ start: p.start, end: p.end, phrase: p })

/** Abschnitt or Einsatz repeat range: restarts from the lead-in. */
export const leadInRange = (s: Span): Range => ({ start: s.start, end: s.end, leadIn: true })

/** Longest silence kept at either end of an Abschnitt repeat. */
const SECTION_PAUSE_MAX = 2.5

/** `s` with a long pause at its start or end cut to SECTION_PAUSE_MAX; a section without notes stays. */
export function trimSection(song: Pick<Song, 'notes'>, s: Span): Span {
  const own = song.notes.filter((n) => n.end > s.start && n.start < s.end)
  if (!own.length) return s
  return {
    start: Math.max(s.start, Math.min(...own.map((n) => n.start)) - SECTION_PAUSE_MAX),
    end: Math.min(s.end, Math.max(...own.map((n) => n.end)) + SECTION_PAUSE_MAX),
  }
}

/** The phrase holding `now`, else the next one, else the last. */
export function phraseRange(song: Song, now: number): Range {
  return rangeOfPhrase(song.phrases.find((x) => x.end > now) ?? song.phrases.at(-1)!)
}

/** The section holding `now`, else the next one; null when none is left. */
export function sectionAt(song: Song, now: number): Section | null {
  return song.sections.find((s) => s.end > now) ?? null
}

/** The own span holding `now`, else the next one; null when none is left. */
export function einsatzRange(song: Song, roles: RoleId[], now: number): Range | null {
  const s = ownSpans(song, roles).find((x) => x.end > now)
  return s ? leadInRange(s) : null
}

/** A–B from two points already snapped to bar lines: swapped when B < A, B on A's bar line moves to the next one (or the song end). */
export function abRange(bars: number[], a: number, b: number, songEnd: number): Range {
  const [start, end] = a <= b ? [a, b] : [b, a]
  return { start, end: end > start ? end : (bars.find((x) => x > start) ?? songEnd) }
}
