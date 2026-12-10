import { arcTarget, type Note, type RoleId, type Song, splitHyphen, visibleNotes } from '../../core/content'
import { barAt } from '../repeat'
import { COLORS, type DrawState, dimOutside, FONT, fit } from './canvas'

/** Colour of a note, syllable or rest: its role's colour when `colours` has one, else mine or other. */
export function noteColour(role: RoleId, mine: boolean, colours?: Partial<Record<RoleId, string>>): string {
  return colours?.[role] ?? (mine ? COLORS.accent : COLORS.other)
}

const MUSIC = "'Noto Music', 'Segoe UI Symbol', 'Apple Symbols', serif"

const MAJOR: Record<string, number> = {
  C: 0,
  G: 1,
  D: 2,
  A: 3,
  E: 4,
  B: 5,
  'F#': 6,
  'C#': 7,
  'G#': 8,
  'D#': 9,
  'A#': 10,
  F: -1,
  Bb: -2,
  Eb: -3,
  Ab: -4,
  Db: -5,
  Gb: -6,
  Cb: -7,
}
const LETTERS = 'CDEFGAB'
const NATURAL = [0, 2, 4, 5, 7, 9, 11]
const SHARP_ORDER = 'FCGDAEB'
const FLAT_ORDER = 'BEADGCF'
/** Staff steps (from E4) of the key signature glyphs, treble clef. */
const SHARP_STEPS = [8, 5, 9, 6, 3, 7, 4]
const FLAT_STEPS = [4, 7, 3, 6, 2, 5, 1]
const GLYPH = { '#': '♯', b: '♭', n: '♮' }

/** Key signature of `song.key` (`F`, `Ebm`): sharps positive, flats negative. */
export function keyFifths(key: string): number {
  const minor = key.endsWith('m')
  return (MAJOR[minor ? key.slice(0, -1) : key] ?? 0) - (minor ? 3 : 0)
}

const shifts = new WeakMap<Song, number>()

/**
 * Semitones (0 or a multiple of 12) the staff writes a song above its sounding pitch: songs whose middle note lies
 * below B3 are drawn as for a treble clef with an 8 underneath, so low voices stay on the lines.
 */
export function octaveShift(song: Song): number {
  let shift = shifts.get(song)
  if (shift === undefined) {
    const midis = song.notes
      .filter((n) => !n.spoken)
      .map((n) => n.midi)
      .sort((a, b) => a - b)
    const median = midis.length ? midis[midis.length >> 1] : 64
    shift = median < 59 ? 12 * Math.ceil((59 - median) / 12) : 0
    shifts.set(song, shift)
  }
  return shift
}

/** Staff position of a note as written: a spoken note (no pitch) on the middle line, else its midi plus `octaveShift`. */
export function notePos(n: Note, song: Song, fifths: number): ReturnType<typeof staffPos> {
  return n.spoken ? { step: 4, acc: '' } : staffPos(n.midi + octaveShift(song), fifths)
}

/**
 * Treble staff position of a midi in a key: `step` 0 = bottom line E4, 2 per line.
 * `acc` = accidental to print ('n' = natural), '' when the key signature covers it.
 * A black key takes the spelling nearer the key on the circle of fifths (Eb and F# in C), a tie sharp in sharp keys
 * and in C, flat otherwise. shortcut: no E#/Cb; upgrade if a song in F#/Gb shows up.
 */
export function staffPos(midi: number, fifths: number): { step: number; acc: '' | '#' | 'b' | 'n' } {
  const pc = ((midi % 12) + 12) % 12
  const oct = Math.floor(midi / 12) - 1
  const keyAcc = (l: string) =>
    fifths > 0 && SHARP_ORDER.slice(0, fifths).includes(l) ? '#' : fifths < 0 && FLAT_ORDER.slice(0, -fifths).includes(l) ? 'b' : ''
  let i = NATURAL.indexOf(pc)
  let acc: '' | '#' | 'b' | 'n'
  if (i >= 0) acc = keyAcc(LETTERS[i]) ? 'n' : ''
  else {
    // sharp spelling sits at (pc·7) mod 12 on the circle, the flat one 12 lower; the key's diatonic middle at fifths + 2
    const d = ((pc * 7) % 12) - fifths - 2
    const alt = d < 6 || (d === 6 && fifths >= 0) ? '#' : 'b'
    i = NATURAL.indexOf(alt === '#' ? pc - 1 : pc + 1)
    acc = keyAcc(LETTERS[i]) === alt ? '' : alt
  }
  return { step: (oct - 4) * 7 + i - 2, acc }
}

/** Most bars per staff page for the canvas CSS width: one per 150 px, 2…4 (phone 2, sideways 3, wide 4). */
export const barsPerPage = (cssWidth: number): number => Math.max(2, Math.min(4, Math.floor(cssWidth / 150)))

/** Staff page (`per` bars) for the playhead; flips when the playhead enters bar per·k. */
export const pageOf = (bars: number[], t: number, per: number) => Math.floor(Math.max(0, bars.filter((b) => b <= t).length - 1) / per)

/** Written values in quarters, sixteenth to whole, dotted up to the dotted half. */
const VALUES = [0.25, 0.5, 1, 2, 4].flatMap((base) => (base < 4 ? [false, true] : [false]).map((dot) => ({ base, dot })))
/** Written value for a `dur` in quarters: the nearest value by ratio (1.4 → dotted quarter, 5 → whole). */
export function noteValue(dur: number): { base: number; dot: boolean } {
  const off = (v: { base: number; dot: boolean }) => Math.abs(Math.log((v.base * (v.dot ? 1.5 : 1)) / dur))
  return VALUES.reduce((a, v) => (off(v) < off(a) ? v : a))
}

/** Written length of a note in quarters. */
const written = (n: Note) => noteValue(n.dur).base * (noteValue(n.dur).dot ? 1.5 : 1)
const EPS = 1e-6

/**
 * Beam groups: per role, runs of eighths and shorter back to back (each starts where the previous written value ends)
 * in the same bar and beat (quarter). A run of one note keeps its flags and is left out. Roles with the same rhythm
 * share one group: each entry is a column of the notes sounding together, one beam over all.
 */
export function beamGroups(notes: Note[]): Note[][][] {
  const groups = new Map<string, Note[][]>()
  const short = (n: Note) => noteValue(n.dur).base <= 0.5
  for (const role of new Set(notes.map((n) => n.role))) {
    let run: Note[] = []
    const close = () => {
      if (run.length > 1) {
        const key = run.map((n) => `${n.bar}:${n.beat}:${written(n)}`).join('|')
        if (!groups.has(key))
          groups.set(
            key,
            run.map(() => []),
          )
        run.forEach((n, i) => {
          groups.get(key)![i].push(n)
        })
      }
      run = []
    }
    for (const n of notes.filter((n) => n.role === role).sort((a, b) => a.bar - b.bar || a.beat - b.beat)) {
      const last = run.at(-1)
      const joins =
        last && short(n) && last.bar === n.bar && Math.floor(last.beat + EPS) === Math.floor(n.beat + EPS) && Math.abs(last.beat + written(last) - n.beat) < EPS
      if (!joins) close()
      if (short(n)) run.push(n)
    }
    close()
  }
  return [...groups.values()]
}

/**
 * Stem tips (y) of a beam group with stems at (x, head y), `up` or down, `len` long: a straight beam from the first to
 * the last natural tip, slope at most 1/4, moved away from the heads until the shortest stem is `min` long.
 */
export function beamTips(heads: [number, number][], up: boolean, len: number, min: number): number[] {
  const dir = up ? -1 : 1
  const [[x0, y0], [x1, y1]] = [heads[0], heads[heads.length - 1]]
  const slope = Math.max(-0.25, Math.min(0.25, (y1 - y0) / (x1 - x0 || 1)))
  const line = heads.map(([x]) => y0 + dir * len + slope * (x - x0))
  const shift = Math.max(0, ...heads.map(([, y], i) => min - dir * (line[i] - y)))
  return line.map((v) => v + dir * shift)
}

/** Rest values, longest first; a value only starts on a multiple of itself from the bar start. No dotted rests. */
const REST_VALUES = [2, 1, 0.5, 0.25]
const snap = (beat: number) => Math.round(beat * 4) / 4
/**
 * Rests of one bar (beats in quarters from the bar start) for the spans no note covers. `len` of a note = its written
 * value. Gap ends snap to the sixteenth grid, so gaps under 1/8 beat vanish. An empty bar gets one whole-bar rest.
 */
export function restsIn(notes: { beat: number; len: number }[], barQ: number): { beat: number; len: number }[] {
  if (!notes.length) return [{ beat: 0, len: barQ }]
  const rests: { beat: number; len: number }[] = []
  let covered = 0
  const fill = (from: number, to: number) => {
    let p = snap(from)
    const end = Math.min(snap(to), barQ)
    while (p < end) {
      const v = REST_VALUES.find((v) => p + v <= end && Math.abs(p / v - Math.round(p / v)) < 1e-9)!
      rests.push({ beat: p, len: v })
      p += v
    }
  }
  for (const n of [...notes].sort((a, b) => a.beat - b.beat)) {
    if (n.beat > covered) fill(covered, n.beat)
    covered = Math.max(covered, n.beat + n.len)
  }
  fill(covered, barQ)
  return rests
}

/** Engraver-style spacing: room grows with duration ^ 0.6, not linearly. */
const SPACING = 0.6
/**
 * x offsets (0..width) of the distinct sorted onsets (beats) of one bar. Segments: the lead-in before the first onset
 * (room for a rest), then each onset to the next or the bar end. Each gets room ∝ its time ^ SPACING, but at least
 * `mins[segment]` (length onsets + 1); short segments take their minimum, long ones give it up. Minimums that do not
 * fit are scaled down together.
 */
export function layoutBar(onsets: number[], barQ: number, width: number, mins: number[]): number[] {
  if (!onsets.length) return []
  const total = mins.reduce((a, v) => a + v, 0)
  const min = total > width ? mins.map((v) => (v * width) / total) : mins
  const weights = [Math.max(0, onsets[0]), ...onsets.map((o, i) => Math.max(0, (onsets[i + 1] ?? Math.max(barQ, o)) - o))].map((d) => d ** SPACING)
  const fixed = weights.map(() => false)
  let scale = 0
  for (;;) {
    const free = width - min.reduce((a, v, i) => a + (fixed[i] ? v : 0), 0)
    const freeWeight = weights.reduce((a, w, i) => a + (fixed[i] ? 0 : w), 0)
    scale = freeWeight > 0 ? free / freeWeight : 0
    const short = weights.findIndex((w, i) => !fixed[i] && w * scale < min[i])
    if (short < 0) break
    fixed[short] = true
  }
  const room = weights.map((w, i) => (fixed[i] ? min[i] : w * scale))
  const xs: number[] = []
  let x = room[0]
  onsets.forEach((_, i) => {
    xs.push(x)
    x += room[i + 1]
  })
  return xs
}

/** One distinct onset of a page: its bar, beat, syllable width at the normal font (0 = none), accidental in front, width of a hyphen after the syllable (0 = none). */
export interface PageOnset {
  bar: number
  beat: number
  label: number
  acc: boolean
  hyphen?: number
}
/** px: head = closest heads, +acc before an accidental; pad = bar line to first head; tail = last head to bar line; sep = between labels. */
export interface PageOptions {
  barQ: number
  width: number
  /** Room left of the page start (clef, key) a first label may use. */
  leftRoom: number
  head: number
  acc: number
  pad: number
  tail: number
  sep: number
  empty: number
  minScale: number
}
export interface PageLayout {
  /** Per page bar: start and width, from the page start. */
  barX: number[]
  barW: number[]
  /** Per onset, from the page start. */
  xs: number[]
  /** Lyric font factor. */
  scale: number
  /** Every head and label fits without squeezing. */
  fits: boolean
}

/** Minimum segments per bar ([lead, …segments], [] for an empty bar) so heads, labels of `L` (label widths) and hyphens of `H` fit. */
function pageMins(bars: number[], onsets: PageOnset[], L: number[], H: number[], o: PageOptions): number[][] {
  const n = onsets.length
  const need = (k: number) => Math.max(o.head + (onsets[k + 1].acc ? o.acc : 0), (L[k] + L[k + 1]) / 2 + o.sep + H[k])
  const left = n ? L[0] / 2 + o.sep / 2 - o.leftRoom : 0
  const right = n ? L[n - 1] / 2 + o.sep / 2 : 0
  const out: number[][] = []
  let k = 0
  let lead = Math.max(o.pad, left)
  for (const b of bars) {
    const idx: number[] = []
    while (k < n && onsets[k].bar === b) idx.push(k++)
    if (!idx.length) {
      out.push([])
      continue
    }
    const m = [lead, ...idx.slice(0, -1).map(need)]
    const last = idx.at(-1)!
    if (last + 1 < n) {
      // the gap over the bar line is split between this tail and the next lead
      const gap = need(last)
      lead = Math.max(o.pad, gap / 2)
      m.push(Math.max(o.tail, gap - lead))
    } else m.push(Math.max(o.tail, right))
    out.push(m)
  }
  return out
}

/**
 * Lays out one staff page so every syllable is drawn on one row and none overlaps another: minimum distances cover
 * heads and half of each neighbour's label, bar widths follow their minimum widths. Too dense: shrink the lyric font
 * down to `minScale`. Still too dense: squeezed (`fits` false; the page split gives such a page fewer bars).
 */
export function layoutPage(bars: number[], onsets: PageOnset[], o: PageOptions): PageLayout {
  const sum = (xs: number[]) => xs.reduce((a, v) => a + v, 0)
  const build = (scale: number): PageLayout => {
    const mins = pageMins(
      bars,
      onsets,
      onsets.map((p) => p.label * scale),
      onsets.map((p) => (p.hyphen ? p.hyphen + o.sep : 0) * scale),
      o,
    )
    const need = mins.map((m) => (m.length ? sum(m) : o.empty))
    const barW = need.map((m) => (o.width * m) / sum(need))
    const barX = barW.map((_, i) => sum(barW.slice(0, i)))
    const xs = bars.flatMap((b, i) =>
      layoutBar(
        onsets.filter((p) => p.bar === b).map((p) => p.beat),
        o.barQ,
        barW[i],
        mins[i],
      ).map((x) => barX[i] + x),
    )
    return { barX, barW, xs, scale, fits: sum(need) <= o.width + 1e-6 }
  }
  let last = build(1)
  for (const scale of [0, 0.25, 0.5, 0.75, 1].map((i) => 1 - i * (1 - o.minScale))) {
    last = build(scale)
    if (last.fits) return last
  }
  return last
}

/**
 * The scrolling staff's endless row, lyric font at full size. Each onset gets `o.width` px per quarter of time ^ SPACING,
 * or its minimum distance when that is more.
 */
export function layoutStrip(bars: number[], onsets: PageOnset[], o: PageOptions): PageLayout {
  const mins = pageMins(
    bars,
    onsets,
    onsets.map((p) => p.label),
    onsets.map((p) => Math.max(0, (p.hyphen ?? 0) - o.sep)), // a hyphen fits between its syllables, no space around it
    o,
  )
  const [barX, barW, xs]: number[][] = [[], [], []]
  let x = 0
  bars.forEach((b, i) => {
    barX.push(x)
    const m = mins[i]
    if (!m.length) {
      barW.push(o.empty)
      x += o.empty
      return
    }
    const beats = onsets.filter((p) => p.bar === b).map((p) => p.beat)
    // the room after the last onset runs over the bar line up to the next bar's first onset
    const lead = mins[i + 1]?.[0] ?? 0
    let at = x + m[0]
    beats.forEach((beat, j) => {
      xs.push(at)
      const need = m[j + 1] + (j === beats.length - 1 ? lead : 0)
      at += Math.max(need, Math.max((beats[j + 1] ?? o.barQ) - beat, 0) ** SPACING * o.width)
    })
    barW.push(at - lead - x)
    x = at - lead
  })
  return { barX, barW, xs, scale: 1, fits: true }
}

/** Pages as [first bar, bar count]: each takes up to `max` bars, fewer while its layout does not `fit`, at least 1. */
export function splitPages(barCount: number, max: number, fits: (first: number, count: number) => boolean): [number, number][] {
  const pages: [number, number][] = []
  for (let first = 0; first < barCount; ) {
    let count = Math.min(max, barCount - first)
    while (count > 1 && !fits(first, count)) count--
    pages.push([first, count])
    first += count
  }
  return pages
}

/** The page holding the bar of song time `t`; 1 ms early counts, as a seek to a bar start can land a hair before it. */
export function pageAt(pages: [number, number][], bars: number[], t: number): [number, number] {
  const bar = barAt(bars, t) - 1
  return pages.find(([first, count]) => bar < first + count) ?? pages[pages.length - 1]
}

/** x of song time `t` between (time, x) points sorted by time: linear between neighbours, clamped to the ends; a later point at the same time wins. */
export function playheadX(points: [number, number][], t: number): number {
  const i = points.findIndex(([pt]) => pt > t)
  if (i === -1) return points[points.length - 1][1]
  if (i === 0) return points[0][1]
  const [[t0, x0], [t1, x1]] = [points[i - 1], points[i]]
  return x0 + ((t - t0) / (t1 - t0)) * (x1 - x0)
}

/**
 * Rest glyphs by length in quarters (4 = whole-bar rest) and where their ink sits: whole hangs from the fourth line,
 * half sits on the middle line, the others centre on a staff step. Placed by measured ink, as system music fonts differ.
 */
const RESTS: Record<number, { glyph: string; anchor: 'top' | 'bottom' | 'centre'; step: number }> = {
  4: { glyph: '\u{1D13B}', anchor: 'top', step: 6 },
  2: { glyph: '\u{1D13C}', anchor: 'bottom', step: 4 },
  1: { glyph: '\u{1D13D}', anchor: 'centre', step: 4 },
  0.5: { glyph: '\u{1D13E}', anchor: 'centre', step: 4 },
  0.25: { glyph: '\u{1D13F}', anchor: 'centre', step: 3 },
}
/** Artboard height: the drawing scales with the canvas height. */
export const BASE = 112

/** Onsets of bars first…first+count−1, sorted: notes sharing a beat, and rests (no syllable) in the gaps of each bar. */
export function pageContent(song: Song, roles: RoleId[], first: number, count: number) {
  const barQ = (song.timeSig[0] * 4) / song.timeSig[1]
  const mine = (n: Note) => roles.includes(n.role)
  const bars = Array.from({ length: count }, (_, i) => first + i)
  const notes = visibleNotes(song.notes, roles).filter((n) => n.bar >= first && n.bar < first + count)
  const keys = [...new Set(notes.map((n) => `${n.bar}:${n.beat}`))]
  const onsets: { bar: number; beat: number; here: Note[]; rest?: { len: number; voice: Note | undefined } }[] = [
    ...keys.map((k) => {
      const here = notes.filter((n) => `${n.bar}:${n.beat}` === k)
      return { bar: here[0].bar, beat: here[0].beat, here }
    }),
    ...bars.flatMap((bar) => {
      const inBar = notes.filter((n) => n.bar === bar)
      return restsIn(
        inBar.map((n) => ({ beat: n.beat, len: written(n) })),
        barQ,
      ).map((r) => {
        // the rest belongs to the voice that just stopped (mine first), else to the one about to start
        const before = inBar.filter((n) => n.beat + written(n) <= r.beat + 1e-9)
        const end = Math.max(...before.map((n) => n.beat + written(n)))
        const ended = before.filter((n) => n.beat + written(n) === end)
        const voice = ended.find(mine) ?? ended[0] ?? inBar.find(mine) ?? inBar[0]
        return { bar, beat: r.beat, here: [], rest: { len: r.len, voice } }
      })
    }),
  ].sort((a, b) => a.bar - b.bar || a.beat - b.beat)
  /** The note whose syllable an onset shows: mine first; none for a rest. */
  const lyric = onsets.map(({ here }) => here.find(mine) ?? here[0])
  return { bars, notes, onsets, lyric }
}

/** Page layout of `content` on a canvas `w` wide at drawing scale `s` (`strip`: the scrolling row); measures the syllables in the bold lyric font. */
export function measurePage(ctx: CanvasRenderingContext2D, song: Song, content: ReturnType<typeof pageContent>, w: number, s: number, strip = false) {
  const fifths = keyFifths(song.key)
  ctx.font = `700 ${12 * s}px ${FONT}` // measured bold: the current note's syllable is drawn bold
  const startX = 46 * s + Math.abs(fifths) * 8 * s
  const onsets = content.onsets.map(({ bar, beat, here }, k) => {
    const { text, hyphen } = splitHyphen(content.lyric[k]?.syllable ?? '')
    return {
      bar,
      beat,
      label: text ? ctx.measureText(text).width : 0,
      acc: here.some((n) => notePos(n, song, fifths).acc !== ''),
      hyphen: hyphen ? ctx.measureText('-').width : 0,
    }
  })
  const o = {
    barQ: (song.timeSig[0] * 4) / song.timeSig[1],
    width: w - 4 - startX,
    leftRoom: startX - 4,
    head: 20 * s, // a flag reaches 11 px right of its head, a rest or head 6 px left of its x
    acc: 12 * s,
    pad: 18 * s,
    tail: 10 * s,
    sep: 4 * s,
    empty: 40 * s,
    minScale: 10 / 12,
  }
  const page = strip ? layoutStrip(content.bars, onsets, { ...o, width: 35 * s }) : layoutPage(content.bars, onsets, o) // 35 px per quarter: about a page bar on a phone
  return { s, startX, ...page }
}

/**
 * (song time, x) of a page's start, each onset and its end, for `playheadX`; bars past the song's end (last page) continue at the last bar's length.
 * A note onset sits at its notes' sung start (singers drift off the bar grid); a rest at its place in the bar, kept between its neighbours.
 */
export function pagePoints(song: Song, content: ReturnType<typeof pageContent>, L: ReturnType<typeof measurePage>): [number, number][] {
  const barQ = (song.timeSig[0] * 4) / song.timeSig[1]
  const nb = song.bars.length
  const lastLen = nb > 1 ? song.bars[nb - 1] - song.bars[nb - 2] : 2
  const barStart = (b: number) => song.bars[b] ?? song.bars[nb - 1] + (b - nb + 1) * lastLen
  const [first, count] = [content.bars[0], content.bars.length]
  const [t0, t1] = [barStart(first), barStart(first + count)]
  const sung = content.onsets.map(({ here }) => (here.length ? Math.min(...here.map((n) => n.start)) : null))
  let prev = t0
  const onsets = content.onsets.map(({ bar, beat }, k): [number, number] => {
    const next = sung.slice(k).find((t) => t != null) ?? t1
    const grid = Math.min(Math.max(barStart(bar) + (beat / barQ) * (barStart(bar + 1) - barStart(bar)), prev), next)
    prev = sung[k] ?? grid
    return [prev, L.startX + L.xs[k]]
  })
  return [[t0, L.startX + L.barX[0]], ...onsets, [t1, L.startX + L.barX[count - 1] + L.barW[count - 1]]]
}

/** Page split per song, canvas size, roles and font state; measuring every page each frame would be too slow. */
const pageCache = new WeakMap<Song, Map<string, [number, number][]>>()
/** Pages of up to `barsPerPage` bars whose syllables fit on one row (fewer bars where they do not); `fixed` bars each when given, squeezed if need be. */
export function staffPages(ctx: CanvasRenderingContext2D, song: Song, roles: RoleId[], w: number, h: number, fixed?: number): [number, number][] {
  const key = `${w}|${h}|${roles.join()}|${globalThis.document?.fonts?.status}|${fixed ?? ''}`
  const bySize = pageCache.get(song) ?? new Map<string, [number, number][]>()
  pageCache.set(song, bySize)
  let pages = bySize.get(key)
  if (!pages) {
    const fits = (first: number, count: number) => measurePage(ctx, song, pageContent(song, roles, first, count), w, h / BASE).fits
    pages = splitPages(song.bars.length, fixed ?? barsPerPage(w), fixed ? () => true : fits)
    bySize.set(key, pages)
  }
  return pages
}

/** The whole song as one row, per song, canvas height, roles and font state; laying it out each frame would be too slow. */
type Strip = { content: ReturnType<typeof pageContent>; L: ReturnType<typeof measurePage>; points: [number, number][] }
const stripCache = new WeakMap<Song, Map<string, Strip>>()
/** Where the scrolling staff's playhead stands: this share along the staff lines (4 … w - 4). */
const SCROLL_AT = 0.25
/** Playhead spot; never left of the row's start, so clef and key are whole before the song starts. */
const spotX = ({ L }: Strip, w: number) => Math.max(L.startX, 4 + SCROLL_AT * (w - 8))

/** The cached row of `song` for this canvas height, roles and font state. */
function strip(ctx: CanvasRenderingContext2D, song: Song, roles: RoleId[], w: number, h: number): Strip {
  const key = `${h}|${roles.join()}|${globalThis.document?.fonts?.status}`
  const byKey = stripCache.get(song) ?? new Map<string, Strip>()
  stripCache.set(song, byKey)
  if (!byKey.has(key)) {
    const content = pageContent(song, roles, 0, song.bars.length)
    const L = measurePage(ctx, song, content, w, h / BASE, true)
    byKey.set(key, { content, L, points: pagePoints(song, content, L) })
  }
  return byKey.get(key)!
}

/** How far the row is shifted left so song time `view` stands at `SCROLL_AT`. */
const stripOffset = (s: Strip, w: number, view: number) => playheadX(s.points, view) - spotX(s, w)

/** Song time of x between (time, x) points sorted by time: the inverse of `playheadX`, clamped to the ends. */
export function timeAtX(points: [number, number][], x: number): number {
  const i = points.findIndex(([, px]) => px > x)
  if (i === -1) return points[points.length - 1][0]
  if (i === 0) return points[0][0]
  const [[t0, x0], [t1, x1]] = [points[i - 1], points[i]]
  return t0 + ((x - x0) / (x1 - x0)) * (t1 - t0)
}

/** Song time under canvas x of the scrolling staff whose playhead spot shows `view`. */
export function staffTimeAt(ctx: CanvasRenderingContext2D, song: Song, roles: RoleId[], view: number, x: number): number {
  const { clientWidth: w, clientHeight: h } = ctx.canvas
  const s = strip(ctx, song, roles, w, h)
  return timeAtX(s.points, x + stripOffset(s, w, view))
}

/** Canvas x of the scrolling staff's playhead spot. */
export function staffSpot(ctx: CanvasRenderingContext2D, song: Song, roles: RoleId[]): number {
  const { clientWidth: w, clientHeight: h } = ctx.canvas
  return spotX(strip(ctx, song, roles, w, h), w)
}

/** The bars of the scrolling row in view at `view` as a page: the row shifted so `view` stands at `SCROLL_AT`. */
function scrolled(ctx: CanvasRenderingContext2D, song: Song, roles: RoleId[], w: number, h: number, view: number) {
  const s = strip(ctx, song, roles, w, h)
  const { content: c, L } = s
  const off = stripOffset(s, w, view)
  const bars = c.bars.filter((_, i) => L.startX + L.barX[i] + L.barW[i] - off > 0 && L.startX + L.barX[i] - off < w)
  const [first, end] = [bars[0], bars[0] + bars.length]
  const k0 = c.onsets.findIndex((o) => o.bar >= first)
  const k1 = k0 + c.onsets.filter((o) => o.bar >= first && o.bar < end).length
  return {
    off,
    content: { bars, notes: c.notes.filter((n) => n.bar >= first && n.bar < end), onsets: c.onsets.slice(k0, k1), lyric: c.lyric.slice(k0, k1) },
    L: { ...L, barX: L.barX.slice(first, end).map((x) => x - off), barW: L.barW.slice(first, end), xs: L.xs.slice(k0, k1).map((x) => x - off) },
  }
}

/** Who sings each note's onset, e.g. "Anna & Mutter" for a part stored once per role: one name per run, not per note. */
export function singers(notes: readonly Note[], names: Partial<Record<RoleId, string>>) {
  const at = new Map<number, Set<string>>()
  for (const n of notes) at.set(n.start, (at.get(n.start) ?? new Set()).add(names[n.role] ?? n.role))
  return (n: Note) => [...(at.get(n.start) ?? [names[n.role] ?? n.role])].sort().join(' & ')
}

/**
 * Treble staff, pages of `staffPages` or (`scroll`) one row moving past a fixed playhead, lyric-aware spacing on one row.
 * Returns the bars drawn; no-op without a context (happy-dom).
 */
export function draw(ctx: CanvasRenderingContext2D | null, state: DrawState): [number, number] | null {
  if (!ctx) return null
  const { song, roles, names, t } = state
  const fifths = keyFifths(song.key)
  const shift = octaveShift(song)
  const barQ = (song.timeSig[0] * 4) / song.timeSig[1]
  const mine = (n: Note) => roles.includes(n.role)
  const { w, h } = fit(ctx)
  let content: ReturnType<typeof pageContent>
  let L: ReturnType<typeof measurePage>
  let off = 0 // scrolling: clef and key ride the row's start and leave with it
  if (state.scroll) ({ content, L, off } = scrolled(ctx, song, roles, w, h, state.view ?? t))
  else {
    const [first, per] = pageAt(staffPages(ctx, song, roles, w, h, state.bars), song.bars, t)
    content = pageContent(song, roles, first, per)
    L = measurePage(ctx, song, content, w, h / BASE)
  }
  const { bars, notes, onsets, lyric } = content
  const first = bars[0]
  const shown: [number, number] = [first, bars.length]
  const index = new Map(onsets.map((o, k) => [`${o.bar}:${o.beat}`, k]))
  const at = (n: Note) => index.get(`${n.bar}:${n.beat}`)!
  const { s, startX } = L
  const gap = 10 * s
  const y = (step: number) => 70 * s - (step * gap) / 2

  // Lines, clef, key signature
  ctx.strokeStyle = ctx.fillStyle = COLORS.muted
  ctx.globalAlpha = 0.7
  ctx.lineWidth = 1
  ctx.beginPath()
  for (let i = 0; i < 5; i++) {
    ctx.moveTo(Math.max(4, 4 - off), y(i * 2)) // before the song start the lines begin at the clef
    ctx.lineTo(w - 4, y(i * 2))
  }
  ctx.stroke()
  ctx.globalAlpha = 1
  ctx.textAlign = 'left'
  ctx.textBaseline = 'alphabetic'
  ctx.font = `${48 * s}px ${MUSIC}`
  ctx.fillText('\u{1D11E}', 6 * s - off, y(0))
  if (shift) {
    ctx.font = `700 ${11 * s}px ${FONT}` // the "8" under the clef: written an octave above the sound
    ctx.textAlign = 'center'
    ctx.fillText('8', 15 * s - off, y(-5)) // below the clef's tail
    ctx.textAlign = 'left'
  }
  ctx.font = `${16 * s}px ${MUSIC}`
  ctx.textBaseline = 'middle'
  const sig = fifths > 0 ? SHARP_STEPS : FLAT_STEPS
  for (let i = 0; i < Math.min(7, Math.abs(fifths)); i++) ctx.fillText(GLYPH[fifths > 0 ? '#' : 'b'], 40 * s + i * 8 * s - off, y(sig[i]))

  // Bar lines at every bar start after the first and at the page end, bar numbers over each bar's start
  ctx.strokeStyle = COLORS.text
  ctx.lineWidth = 1.5
  ctx.beginPath()
  for (const x of [...L.barX.slice(1), L.barX.at(-1)! + L.barW.at(-1)!]) {
    ctx.moveTo(startX + x, y(8))
    ctx.lineTo(startX + x, y(0))
  }
  ctx.stroke()
  ctx.fillStyle = COLORS.muted
  ctx.textBaseline = 'alphabetic'
  ctx.font = `${10 * s}px ${FONT}`
  bars.forEach((b, i) => {
    ctx.fillText(String(b + 1), startX + L.barX[i] + 3 * s, 27 * s)
  })

  const x = (n: Note) => startX + L.xs[at(n)]
  const colour = (n: Note) => noteColour(n.role, mine(n), state.colours)
  const sounding = notes.filter((n) => n.start <= t && t < n.end)
  const current = sounding.find(mine) ?? sounding[0]

  if (current) {
    ctx.fillStyle = colour(current)
    ctx.globalAlpha = 0.2
    ctx.beginPath()
    ctx.roundRect(x(current) - 17 * s, 22 * s, 34 * s, 56 * s, 8 * s)
    ctx.fill()
    ctx.globalAlpha = 1
  }

  // Playhead, dashed as in the piano roll: moves from onset to onset, so the singer sees the next entry coming
  // Browsing: none while the playhead is out of view (clamped, it would stand at the edge)
  const points = pagePoints(song, content, L)
  if (state.view === undefined || (t >= points[0][0] && t <= points[points.length - 1][0])) {
    const px = playheadX(points, t)
    ctx.strokeStyle = COLORS.text
    ctx.lineWidth = 1.5
    ctx.setLineDash([3, 4])
    ctx.beginPath()
    ctx.moveTo(px, 22 * s)
    ctx.lineTo(px, 78 * s)
    ctx.stroke()
    ctx.setLineDash([])
  }

  // Names of who sings above each run of notes with the same singers; one that would overprint the previous is left
  // out. Scrolling: over the run's first note, none for a run begun out of view, so names do not jump as bars come and go
  ctx.textAlign = 'center'
  ctx.textBaseline = 'alphabetic'
  ctx.font = `700 ${11 * s}px ${FONT}`
  const all = visibleNotes(song.notes, roles)
  const who = singers(all, names)
  let right = -Infinity
  for (let i = 0; i < notes.length; ) {
    let j = i
    const label = who(notes[i])
    while (j + 1 < notes.length && who(notes[j + 1]) === label) j++
    const cx = state.scroll ? x(notes[i]) : (x(notes[i]) + x(notes[j])) / 2
    const before = all[all.indexOf(notes[i]) - 1]
    const goesOn = state.scroll && !!before && who(before) === label
    const half = ctx.measureText(label).width / 2
    if (!goesOn && cx - half > right + 4 * s) {
      ctx.fillStyle = colour(notes[i])
      ctx.fillText(label, cx, 18 * s)
      right = cx + half
    }
    i = j + 1
  }

  // Beam groups: all stems one way (the head farthest from the middle line decides), each ending on the beam
  const stemX = (n: Note, up: boolean) => x(n) + (up ? 5 : -5) * s
  const groups = beamGroups(notes)
  // stem: from where the column's one stem starts, on the note drawing it (mine first); null for the other heads
  const beamed = new Map<Note, { up: boolean; tip: number; stem: number | null }>()
  for (const g of groups) {
    const steps = g.map((col) => col.map((n) => notePos(n, song, fifths).step))
    const up = steps.flat().reduce((a, v) => (Math.abs(v - 4) > Math.abs(a - 4) ? v : a)) < 4
    // the beam's distance counts from the head nearest it
    const tips = beamTips(
      g.map((col, i) => [stemX(col[0], up), y(up ? Math.max(...steps[i]) : Math.min(...steps[i]))]),
      up,
      28 * s,
      24 * s,
    )
    g.forEach((col, i) => {
      const owner = col.find(mine) ?? col[0]
      const far = y(up ? Math.min(...steps[i]) : Math.max(...steps[i]))
      for (const n of col) beamed.set(n, { up, tip: tips[i], stem: n === owner ? far : null })
    })
  }

  for (const n of notes) {
    const nx = x(n)
    const { step, acc } = notePos(n, song, fifths)
    const ny = y(step)
    const { base, dot } = noteValue(n.dur)
    const beam = beamed.get(n)
    const up = beam?.up ?? step < 4
    const sx = stemX(n, up)
    const tip = beam?.tip ?? ny + (up ? -28 : 28) * s
    const rx = (base === 4 ? 6.5 : 5.5) * s
    ctx.strokeStyle = ctx.fillStyle = colour(n)
    ctx.lineWidth = 1.5
    ctx.beginPath()
    for (let st = -2; st >= step; st -= 2) {
      ctx.moveTo(nx - rx - 3.5 * s, y(st)) // ledger lines below
      ctx.lineTo(nx + rx + 3.5 * s, y(st))
    }
    for (let st = 10; st <= step; st += 2) {
      ctx.moveTo(nx - rx - 3.5 * s, y(st)) // and above
      ctx.lineTo(nx + rx + 3.5 * s, y(st))
    }
    if (base < 4 && beam?.stem !== null) {
      ctx.moveTo(sx, beam?.stem ?? ny)
      ctx.lineTo(sx, tip)
    }
    ctx.stroke()
    // flags (unless beamed): one for an eighth, two for a sixteenth, on the right of the stem, curling back to the head
    const flags = beam ? 0 : base === 0.5 ? 1 : base === 0.25 ? 2 : 0
    const dir = up ? 1 : -1
    ctx.lineWidth = 1.8 * s
    for (let k = 0; k < flags; k++) {
      const fy = tip + dir * k * 6 * s
      ctx.beginPath()
      ctx.moveTo(sx, fy)
      ctx.bezierCurveTo(sx + 1 * s, fy + dir * 6 * s, sx + 8 * s, fy + dir * 8 * s, sx + 6 * s, fy + dir * 16 * s)
      ctx.stroke()
    }
    // head: a slash for a spoken note (rhythm only), hollow for half and whole
    ctx.beginPath()
    if (n.spoken) {
      ctx.lineWidth = 2.5 * s
      ctx.moveTo(nx - rx, ny + gap / 2)
      ctx.lineTo(nx + rx, ny - gap / 2)
      ctx.stroke()
    } else {
      ctx.ellipse(nx, ny, rx, 4 * s, base === 4 ? -Math.PI / 18 : -Math.PI / 9, 0, 2 * Math.PI)
      if (base >= 2) {
        ctx.lineWidth = 1.6 * s
        ctx.stroke()
      } else ctx.fill()
    }
    if (dot) {
      ctx.beginPath()
      ctx.arc(nx + rx + 4 * s, step % 2 === 0 ? y(step + 1) : ny, 1.7 * s, 0, 2 * Math.PI) // a dot on a line sits in the space above
      ctx.fill()
    }
    if (acc) {
      ctx.font = `${14 * s}px ${MUSIC}`
      ctx.textBaseline = 'middle'
      ctx.fillText(GLYPH[acc], nx - 13 * s, ny)
      ctx.textBaseline = 'alphabetic'
    }
  }

  // Beams from tip towards the heads: one over the group, a second between neighbouring sixteenths, a stub for a lone one
  for (const cols of groups) {
    const g = cols.map((col) => col[0])
    const { up } = beamed.get(g[0])!
    const [a, b] = [g[0], g.at(-1)!]
    const [xa, xb, ya, yb] = [stemX(a, up), stemX(b, up), beamed.get(a)!.tip, beamed.get(b)!.tip]
    const dir = up ? 1 : -1
    const beam = (x0: number, x1: number, level: number) => {
      const at = (px: number) => ya + ((yb - ya) * (px - xa)) / (xb - xa) + dir * level * 7 * s
      ctx.beginPath()
      ctx.moveTo(x0, at(x0))
      ctx.lineTo(x1, at(x1))
      ctx.lineTo(x1, at(x1) + dir * 4 * s)
      ctx.lineTo(x0, at(x0) + dir * 4 * s)
      ctx.fill()
    }
    ctx.fillStyle = colour(cols[0].find(mine) ?? a)
    beam(xa - 0.75, xb + 0.75, 0) // over the stems' line width
    const sixteenth = g.map((n) => noteValue(n.dur).base === 0.25)
    g.forEach((n, i) => {
      if (!sixteenth[i]) return
      const sx = stemX(n, up)
      if (sixteenth[i + 1]) beam(sx, stemX(g[i + 1], up), 1)
      else if (!sixteenth[i - 1]) beam(i > 0 ? sx - 8 * s : sx, i > 0 ? sx : sx + 8 * s, 1)
    })
  }

  // Ties and slurs: an arc to the next note of the same role, below the heads when the stem points up, else above;
  // over a page turn the arc runs out at the page end and comes in at the next page's start
  ctx.lineWidth = 1.5 * s
  const follow = (n: Note) => all[arcTarget(all, all.indexOf(n))] as Note | undefined
  const [pageL, pageR] = [startX + L.barX[0], startX + L.barX.at(-1)! + L.barW.at(-1)!]
  const arc = (n: Note, x0: number, x1: number, a: number, b: number) => {
    const dir = a < 4 ? 1 : -1
    const [y0, y1] = [y(a) + dir * 6 * s, y(b) + dir * 6 * s]
    ctx.strokeStyle = colour(n)
    ctx.beginPath()
    ctx.moveTo(x0, y0)
    ctx.bezierCurveTo(x0 + (x1 - x0) / 3, y0 + dir * 6 * s, x1 - (x1 - x0) / 3, y1 + dir * 6 * s, x1, y1)
    ctx.stroke()
  }
  for (const n of all) {
    const next = n.slur || n.tie ? follow(n) : undefined
    const [from, to] = [notes.includes(n), next && notes.includes(next)]
    if (!next || (!from && !to)) continue
    const [a, b] = [notePos(n, song, fifths).step, notePos(next, song, fifths).step]
    if (from && to) arc(n, x(n) + 6 * s, x(next) - 6 * s, a, b)
    else if (from) arc(n, x(n) + 6 * s, pageR, a, a)
    else arc(n, pageL, x(next) - 6 * s, b, b)
  }

  // Rests, faint in the colour of their voice; a whole-bar rest hangs from the fourth line, centred in the bar
  ctx.textAlign = 'center'
  ctx.textBaseline = 'alphabetic'
  ctx.font = `${32 * s}px ${MUSIC}`
  const ink = (m: TextMetrics) => m.actualBoundingBoxAscent + m.actualBoundingBoxDescent
  ctx.font = `${(32 * s * 2.8 * gap) / (ink(ctx.measureText(RESTS[1].glyph)) || 2.8 * gap)}px ${MUSIC}` // quarter rest ink = 2.8 spaces
  ctx.globalAlpha = 0.6
  onsets.forEach(({ bar, rest }, k) => {
    if (!rest) return
    const i = bar - first
    const whole = rest.len >= barQ || rest.len >= 4
    const { glyph, anchor, step } = RESTS[whole ? 4 : rest.len]
    const m = ctx.measureText(glyph)
    const [a, d] = [m.actualBoundingBoxAscent, m.actualBoundingBoxDescent]
    const base = anchor === 'top' ? y(step) + a : anchor === 'bottom' ? y(step) - d : y(step) + (a - d) / 2
    ctx.fillStyle = rest.voice ? colour(rest.voice) : COLORS.muted
    ctx.fillText(glyph, whole ? startX + L.barX[i] + L.barW[i] / 2 : startX + L.xs[k], base)
  })
  ctx.globalAlpha = 1

  // Syllables: one per onset, all of them, on one row; a word that goes on gets a hyphen centred in the gap to its
  // next syllable on the page when it fits there (syllables close together read as one word), or just after it when
  // that one is on a later page
  const font = (n: Note) => `${n === current && mine(n) ? 700 : 400} ${12 * s * L.scale}px ${FONT}`
  const words = lyric.map((n) => splitHyphen(n?.syllable ?? ''))
  const half = lyric.map((n, k) => {
    if (!n) return 0
    ctx.font = font(n)
    return ctx.measureText(words[k].text).width / 2
  })
  lyric.forEach((n, k) => {
    if (!n || !words[k].text) return
    ctx.font = font(n)
    ctx.fillStyle = colour(n)
    const cx = startX + L.xs[k]
    ctx.fillText(words[k].text, cx, 100 * s)
    if (!words[k].hyphen) return
    const next = lyric.findIndex((m, j) => j > k && m?.role === n.role && words[j].text)
    ctx.font = `400 ${12 * s * L.scale}px ${FONT}`
    const from = cx + half[k]
    const dash = ctx.measureText('-').width
    if (next < 0) ctx.fillText('-', from + 2 * s + dash / 2, 100 * s)
    else {
      const to = startX + L.xs[next] - half[next]
      if (to - from >= dash - 0.5) ctx.fillText('-', (from + to) / 2, 100 * s) // a room of exactly the dash may round below it
    }
  })

  // Repeat: the page outside the range dimmed, a line at the range start when it is on this page
  if (state.repeat) {
    const { start, end } = state.repeat
    const [left, right] = [points[0], points.at(-1)!]
    dimOutside(ctx, left[1], playheadX(points, start), playheadX(points, end), right[1], h) // playheadX clamps to the page
    if (start >= left[0] && start < right[0]) {
      ctx.strokeStyle = COLORS.accent
      ctx.lineWidth = 2
      ctx.beginPath()
      ctx.moveTo(playheadX(points, start), 22 * s)
      ctx.lineTo(playheadX(points, start), 78 * s)
      ctx.stroke()
    }
  }
  return shown
}
