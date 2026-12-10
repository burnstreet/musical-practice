import { describe, expect, it, vi } from 'vitest'
import { COLORS } from '../src/app/draw/canvas'
import {
  draw as drawRoll,
  foldSlips,
  foldToTargetOctave,
  inWindow,
  lyricXs,
  nearWindow,
  octaveVote,
  rollTimeAt,
  rollWindow,
  rowRange,
  zoomRange,
} from '../src/app/draw/roll'
import {
  barsPerPage,
  beamGroups,
  beamTips,
  draw as drawStaff,
  keyFifths,
  layoutBar,
  layoutPage,
  layoutStrip,
  noteColour,
  notePos,
  noteValue,
  octaveShift,
  type PageOnset,
  pageAt,
  pageOf,
  pagePoints,
  playheadX,
  restsIn,
  singers,
  splitPages,
  staffPos,
  staffTimeAt,
} from '../src/app/draw/staff'
import { arcTarget, type Note, type Song } from '../src/core/content'

describe('staff layout', () => {
  it('reads the key signature from song.key', () => {
    expect(keyFifths('C')).toBe(0)
    expect(keyFifths('F')).toBe(-1)
    expect(keyFifths('D')).toBe(2)
    expect(keyFifths('Bb')).toBe(-2)
    expect(keyFifths('Am')).toBe(0)
    expect(keyFifths('Ebm')).toBe(-6)
    expect(keyFifths('F#m')).toBe(3)
  })

  it('places a midi on the treble staff, steps from the bottom line E4', () => {
    expect(staffPos(64, 0).step).toBe(0) // E4
    expect(staffPos(77, 0).step).toBe(8) // F5, top line
    expect(staffPos(60, 0).step).toBe(-2) // C4, ledger line
    expect(staffPos(71, 0).step).toBe(4) // B4, middle line
  })

  it('writes a song with a low median note an octave higher, others as sounded', () => {
    const song = (midis: number[]) => ({ notes: midis.map((midi) => ({ midi })) }) as unknown as Song
    expect(octaveShift(song([55, 56, 57, 59, 62]))).toBe(12) // men's range G3-D4, median 57
    expect(octaveShift(song([43, 44, 45]))).toBe(24)
    expect(octaveShift(song([60, 62, 64, 65]))).toBe(0)
    expect(octaveShift(song([]))).toBe(0)
  })

  it('writes a spoken note on the middle line without accidental, and leaves it out of the octave shift', () => {
    const notes = [55, 56, 57, 59, 62].map((midi) => ({ midi })) as Note[]
    const song = { notes: [...notes, ...Array(9).fill({ midi: 71, spoken: true })] } as unknown as Song
    expect(octaveShift(song)).toBe(12) // the sung median 57, not the spoken 71
    expect(notePos({ midi: 61, spoken: true } as Note, song, 0)).toEqual({ step: 4, acc: '' })
    expect(notePos({ midi: 61 } as Note, song, 0)).toEqual(staffPos(73, 0))
  })

  it('needs no accidental for pitches in the key', () => {
    expect(staffPos(70, -1)).toEqual({ step: 4, acc: '' }) // Bb in F
    expect(staffPos(66, 1)).toEqual({ step: 1, acc: '' }) // F# in G
    expect(staffPos(67, 0)).toEqual({ step: 2, acc: '' }) // G in C
  })

  it('marks pitches outside the key', () => {
    expect(staffPos(66, 0)).toEqual({ step: 1, acc: '#' }) // F# in C
    expect(staffPos(63, -1)).toEqual({ step: 0, acc: 'b' }) // Eb in F
    expect(staffPos(71, -1)).toEqual({ step: 4, acc: 'n' }) // B natural in F
    expect(staffPos(65, 2)).toEqual({ step: 1, acc: 'n' }) // F natural in D
  })

  it('spells a black key by the nearer side of the circle of fifths', () => {
    expect(staffPos(63, 0)).toEqual({ step: 0, acc: 'b' }) // Eb in C, not D#
    expect(staffPos(70, 0)).toEqual({ step: 4, acc: 'b' }) // Bb in C
    expect(staffPos(61, 0)).toEqual({ step: -2, acc: '#' }) // C# in C
    expect(staffPos(66, -1)).toEqual({ step: 1, acc: '#' }) // F# in F, not Gb
    expect(staffPos(68, 0)).toEqual({ step: 2, acc: '#' }) // G#/Ab tie: sharp in C
  })

  it('flips the page every 4 bars on a wide staff, every 2 on a narrow one', () => {
    const bars = [0, 2, 4, 6, 8, 10]
    expect(pageOf(bars, 0, 4)).toBe(0)
    expect(pageOf(bars, 7.9, 4)).toBe(0)
    expect(pageOf(bars, 8, 4)).toBe(1)
    expect(pageOf(bars, -1, 4)).toBe(0)
    expect(pageOf(bars, 3.9, 2)).toBe(0)
    expect(pageOf(bars, 4, 2)).toBe(1)
    expect(pageOf(bars, 8, 2)).toBe(2)
  })

  it('allows one bar per 150 css px, 2 to 4', () => {
    expect(barsPerPage(300)).toBe(2)
    expect(barsPerPage(449)).toBe(2)
    expect(barsPerPage(450)).toBe(3)
    expect(barsPerPage(600)).toBe(4)
    expect(barsPerPage(900)).toBe(4)
  })
})

describe('note values', () => {
  it('maps dur in quarters to the written value', () => {
    expect(noteValue(4)).toEqual({ base: 4, dot: false }) // whole
    expect(noteValue(3)).toEqual({ base: 2, dot: true }) // dotted half
    expect(noteValue(2)).toEqual({ base: 2, dot: false })
    expect(noteValue(1.5)).toEqual({ base: 1, dot: true })
    expect(noteValue(1)).toEqual({ base: 1, dot: false })
    expect(noteValue(0.75)).toEqual({ base: 0.5, dot: true })
    expect(noteValue(0.5)).toEqual({ base: 0.5, dot: false })
    expect(noteValue(0.25)).toEqual({ base: 0.25, dot: false })
  })

  it('quantises odd durations to the nearest value', () => {
    expect(noteValue(0.9)).toEqual({ base: 1, dot: false })
    expect(noteValue(1.4)).toEqual({ base: 1, dot: true })
    expect(noteValue(2.2)).toEqual({ base: 2, dot: false })
    expect(noteValue(0.3)).toEqual({ base: 0.25, dot: false })
    expect(noteValue(0.1)).toEqual({ base: 0.25, dot: false })
    expect(noteValue(5)).toEqual({ base: 4, dot: false })
  })
})

describe('rests', () => {
  const n = (beat: number, len: number) => ({ beat, len })
  it('fills an empty bar with one whole-bar rest, also in 3/4', () => {
    expect(restsIn([], 4)).toEqual([n(0, 4)])
    expect(restsIn([], 3)).toEqual([n(0, 3)])
  })
  it('fills the gaps before, between and after notes on the beat grid', () => {
    // 4/4: quarter on 1, eighth on 2.5 -> quarter rest on 0, eighth rest on 2, quarter rest on 3
    expect(restsIn([n(1, 1), n(2.5, 0.5)], 4)).toEqual([n(0, 1), n(2, 0.5), n(3, 1)])
  })
  it('uses a half rest only on a half-bar boundary', () => {
    expect(restsIn([n(0, 1)], 4)).toEqual([n(1, 1), n(2, 2)])
    expect(restsIn([n(0, 2)], 4)).toEqual([n(2, 2)])
    expect(restsIn([n(3, 1)], 4)).toEqual([n(0, 2), n(2, 1)])
  })
  it('splits off-beat gaps into eighths and sixteenths', () => {
    expect(restsIn([n(0, 0.25), n(1, 1)], 4)).toEqual([n(0.25, 0.25), n(0.5, 0.5), n(2, 2)])
  })
  it('quantises gaps shorter than an eighth of a beat away', () => {
    expect(restsIn([n(0, 0.95), n(1, 3)], 4)).toEqual([])
    expect(restsIn([n(0, 1), n(1.1, 2.9)], 4)).toEqual([])
  })
  it('treats overlapping notes (other voices) as one covered span', () => {
    expect(restsIn([n(0, 2), n(1, 2)], 4)).toEqual([n(3, 1)])
  })
})

describe('bar spacing', () => {
  it('spaces equal values equally', () => {
    expect(layoutBar([0, 1, 2, 3], 4, 400, [0, 0, 0, 0, 0])).toEqual([0, 100, 200, 300])
  })

  it('gives longer notes more room, less than proportional', () => {
    // half + two quarters: 2^0.6 = 1.516 against 1, so the half takes 400 · 1.516 / 3.516 = 172.45
    const [a, b, c] = layoutBar([0, 2, 3], 4, 400, [0, 0, 0, 0])
    expect(a).toBe(0)
    expect(b).toBeCloseTo(172.45, 1)
    expect(c - b).toBeCloseTo(113.8, 1)
  })

  it('keeps the rest before the first note', () => {
    expect(layoutBar([1, 2, 3], 4, 400, [0, 0, 0, 0])).toEqual([100, 200, 300])
  })

  it('holds a minimum distance and takes it from the long notes', () => {
    // four sixteenths would get 23.7 each; they get 30 and the dotted half the rest
    expect(layoutBar([0, 0.25, 0.5, 0.75, 1], 4, 200, [0, 30, 30, 30, 30, 0])).toEqual([0, 30, 60, 90, 120])
  })

  it('squeezes evenly when even the minimum does not fit', () => {
    expect(layoutBar([0, 0.5, 1, 1.5], 4, 60, [0, 30, 30, 30, 30])).toEqual([0, 15, 30, 45])
  })
})

describe('lyric-aware page layout', () => {
  // px at scale 1; acc: extra room before an accidental, sep: gap between labels
  const opts = { barQ: 4, leftRoom: 40, head: 16, acc: 12, pad: 18, tail: 10, sep: 4, empty: 40, minScale: 10 / 12 }
  const on = (bar: number, beat: number, label: number, acc = false): PageOnset => ({ bar, beat, label, acc })
  /** Every label drawn, none overlapping another in its row, none past the page edges. */
  const check = (onsets: PageOnset[], width: number, r: ReturnType<typeof layoutPage>) => {
    expect(r.xs).toHaveLength(onsets.length)
    const half = (k: number) => (onsets[k].label * r.scale) / 2
    onsets.forEach((_, k) => {
      expect(r.xs[k] - half(k), `left edge of ${k}`).toBeGreaterThanOrEqual(-opts.leftRoom - 1e-6)
      expect(r.xs[k] + half(k), `right edge of ${k}`).toBeLessThanOrEqual(width + 1e-6)
      const next = k + 1
      if (next < onsets.length) expect(r.xs[next] - r.xs[k], `labels ${k} and ${next}`).toBeGreaterThanOrEqual(half(k) + half(next) + opts.sep - 1e-6)
    })
  }

  it('keeps the normal size when the labels fit', () => {
    const onsets = [on(0, 0, 20), on(0, 2, 30), on(1, 0, 25), on(1, 1, 40)]
    const r = layoutPage([0, 1], onsets, { ...opts, width: 400 })
    expect(r).toMatchObject({ scale: 1, fits: true })
    check(onsets, 400, r)
  })

  it('gives a bar with long syllables more width than a sparse one', () => {
    const onsets = [on(0, 0, 10), on(1, 0, 60), on(1, 1, 60), on(1, 2, 60), on(1, 3, 60)]
    const r = layoutPage([0, 1], onsets, { ...opts, width: 400 })
    expect(r.barW[1]).toBeGreaterThan(r.barW[0] * 2)
    expect(r.barW[0] + r.barW[1]).toBeCloseTo(400)
    check(onsets, 400, r)
  })

  it('keeps labels apart across a bar line', () => {
    const onsets = [on(0, 0, 10), on(0, 3.5, 50), on(1, 0, 50)]
    const r = layoutPage([0, 1], onsets, { ...opts, width: 300 })
    check(onsets, 300, r)
  })

  it('shrinks the lyric font when the labels do not fit', () => {
    // 8 eighths of 40 px labels: 8 · 44 = 352 needed at normal size
    const onsets = Array.from({ length: 8 }, (_, i) => on(Math.floor(i / 4), (i % 4) * 0.5, 40))
    const r = layoutPage([0, 1], onsets, { ...opts, width: 330 })
    expect(r.fits).toBe(true)
    expect(r.scale).toBeLessThan(1)
    expect(r.scale).toBeGreaterThanOrEqual(opts.minScale)
    check(onsets, 330, r)
  })

  it('says when even the small font does not fit', () => {
    const onsets = Array.from({ length: 16 }, (_, i) => on(Math.floor(i / 8), (i % 8) * 0.5, 40, i % 3 === 0))
    expect(layoutPage([0, 1], onsets, { ...opts, width: 500 }).fits).toBe(false)
  })

  it('puts each bar right after the previous one, its notes inside it', () => {
    const onsets = [on(0, 0, 20), on(0, 2, 30), on(1, 1, 60), on(2, 0, 10), on(2, 3, 25)]
    const r = layoutPage([0, 1, 2], onsets, { ...opts, width: 600 })
    expect(r.barX[0]).toBe(0)
    expect(r.barX[1]).toBeCloseTo(r.barW[0])
    expect(r.barX[2]).toBeCloseTo(r.barW[0] + r.barW[1])
    expect(r.barX[2] + r.barW[2]).toBeCloseTo(600)
    onsets.forEach((p, k) => {
      expect(r.xs[k]).toBeGreaterThanOrEqual(r.barX[p.bar] + opts.pad - 1e-6) // room for an accidental after the bar line
      expect(r.xs[k]).toBeLessThanOrEqual(r.barX[p.bar] + r.barW[p.bar] - opts.tail + 1e-6)
    })
  })

  it('gives a rest its own place between notes, without a label', () => {
    const onsets = [on(0, 0, 30), on(0, 1, 0), on(0, 2, 30)] // quarter, quarter rest, half
    const r = layoutPage([0], onsets, { ...opts, width: 300 })
    expect(r.xs[1] - r.xs[0]).toBeGreaterThanOrEqual(opts.head)
    expect(r.xs[2] - r.xs[1]).toBeGreaterThanOrEqual(opts.head)
    check(onsets, 300, r)
  })

  it('leaves an empty bar its minimum width', () => {
    const onsets = [on(0, 0, 30), on(0, 1, 30)]
    const r = layoutPage([0, 1], onsets, { ...opts, width: 400 })
    expect(r.barW[1]).toBeGreaterThan(0)
    check(onsets, 400, r)
  })

  it('leaves room for the hyphen after a syllable whose word goes on', () => {
    // sixteenths take their minimum: 30 + 4 without a hyphen, a 6 px hyphen and 4 more space with one
    const onsets = [{ ...on(0, 0, 30), hyphen: 6 }, on(0, 0.25, 30), on(0, 0.5, 30)]
    const r = layoutPage([0], onsets, { ...opts, width: 150 })
    expect(r.xs[1] - r.xs[0]).toBeCloseTo(30 + opts.sep + 6 + opts.sep)
    expect(r.xs[2] - r.xs[1]).toBeCloseTo(30 + opts.sep)
  })
})

describe('scrolling row layout', () => {
  // as the page options, width = least px per quarter
  const opts = { barQ: 4, leftRoom: 40, head: 16, acc: 12, pad: 18, tail: 10, sep: 4, empty: 40, minScale: 10 / 12, width: 30 }
  const on = (bar: number, beat: number, label = 10): PageOnset => ({ bar, beat, label, acc: false })
  const gaps = (xs: number[]) => xs.slice(1).map((x, i) => x - xs[i])

  it('gives a quarter more room than an eighth, less than twice (time ^ 0.6)', () => {
    const r = layoutStrip([0], [on(0, 0), on(0, 1), on(0, 1.5), on(0, 1.75), on(0, 2)], { ...opts, width: 200 })
    const [q, e, s] = gaps(r.xs)
    expect(q).toBeCloseTo(e * 2 ** 0.6)
    expect(e).toBeCloseTo(s * 2 ** 0.6)
  })
  it('gives the last note its full room before the bar line, the next lead after it', () => {
    const r = layoutStrip(
      [0, 1],
      [0, 1, 2, 3].flatMap((b) => [on(0, b), on(1, b)]).sort((a, b) => a.bar - b.bar || a.beat - b.beat),
      opts,
    )
    const g = gaps(r.xs)
    for (const i of [0, 1, 2, 4, 5, 6]) expect(g[i]).toBeCloseTo(g[0])
    expect(r.barX[1] - r.xs[3]).toBeCloseTo(g[0])
    expect(r.xs[4] - r.barX[1]).toBeCloseTo(opts.pad)
  })
  it('keeps an eighth at the bar end off the bar line', () => {
    // quarter, quarter rest, eighth rest, eighth
    const r = layoutStrip([0, 1], [on(0, 2), on(0, 3, 0), on(0, 3.5), on(1, 0)], opts)
    expect(r.barX[1] - r.xs[2]).toBeCloseTo(0.5 ** 0.6 * opts.width)
  })
  it('keeps wide syllables apart over the bar line', () => {
    const r = layoutStrip([0, 1], [on(0, 3.5, 80), on(1, 0, 80)], opts)
    expect(r.xs[1] - r.xs[0]).toBeGreaterThanOrEqual(80 + opts.sep - 1e-6)
    expect(r.barX[1] - r.xs[0]).toBeGreaterThanOrEqual(opts.tail - 1e-6)
    expect(r.xs[1] - r.barX[1]).toBeGreaterThanOrEqual(opts.pad - 1e-6)
  })
  it('slows down on longer notes: a half gets more room than a quarter, less than twice', () => {
    const r = layoutStrip([0, 1], [on(0, 0), on(0, 1), on(0, 3), on(1, 0)], opts)
    const [, half] = gaps(r.xs)
    const quarter = gaps(r.xs)[0]
    expect(half).toBeGreaterThan(quarter)
    expect(half).toBeLessThan(2 * quarter)
  })
  it('widens only the gap a syllable needs, never squeezing it', () => {
    const r = layoutStrip([0], [on(0, 0, 60), on(0, 0.5, 0), on(0, 1, 0)], opts)
    expect(gaps(r.xs)[0]).toBeGreaterThanOrEqual(60 / 2 + opts.sep - 1e-6)
    expect(gaps(r.xs)[1]).toBeLessThan(gaps(r.xs)[0]) // the second eighth needs less and gets less
  })
})

describe('beams', () => {
  const n = (beat: number, dur: number, role = 'chor', bar = 0) =>
    ({ start: bar * 4 + beat, end: bar * 4 + beat + dur, midi: 67, syllable: 'la', role, phrase: 0, bar, beat, dur }) as Note
  const beats = (groups: Note[][][]) => groups.map((g) => g.map((col) => col[0].beat))

  it('beams back-to-back eighths of one beat', () => {
    expect(beats(beamGroups([n(0, 0.5), n(0.5, 0.5), n(1, 0.5), n(1.5, 0.5), n(2, 1)]))).toEqual([
      [0, 0.5],
      [1, 1.5],
    ])
  })
  it('beams a dotted eighth with its sixteenth and four sixteenths together', () => {
    expect(beats(beamGroups([n(0, 0.75), n(0.75, 0.25), n(1, 0.25), n(1.25, 0.25), n(1.5, 0.25), n(1.75, 0.25)]))).toEqual([
      [0, 0.75],
      [1, 1.25, 1.5, 1.75],
    ])
  })
  it('leaves a lone eighth, eighths across a beat, a rest or a bar line, and quarters unbeamed', () => {
    expect(beamGroups([n(0, 1), n(1, 0.5), n(2.5, 0.5), n(3, 1)])).toEqual([]) // lone eighths
    expect(beamGroups([n(0.5, 0.5), n(1, 0.5)])).toEqual([]) // across beats 1 and 2
    expect(beamGroups([n(0, 0.25), n(0.5, 0.5)])).toEqual([]) // a sixteenth rest between
    expect(beamGroups([n(3.5, 0.5), n(0, 0.5, 'chor', 1)])).toEqual([])
    expect(beamGroups([n(0, 1), n(1, 1)])).toEqual([])
  })
  it('beams roles with the same rhythm once, as chords', () => {
    const g = beamGroups([n(0, 0.5, 'lena'), n(0, 0.5, 'chor'), n(0.5, 0.5, 'lena'), n(0.5, 0.5, 'chor')])
    expect(g.map((x) => x.map((col) => col.map((y) => y.role)))).toEqual([
      [
        ['lena', 'chor'],
        ['lena', 'chor'],
      ],
    ])
  })
  it('beams roles with different rhythms on their own', () => {
    const g = beamGroups([n(0, 0.5, 'lena'), n(0.5, 0.5, 'lena'), n(0, 0.75, 'chor'), n(0.75, 0.25, 'chor')])
    expect(beats(g)).toEqual([
      [0, 0.5],
      [0, 0.75],
    ])
  })

  it('lays a flat beam over heads on one line', () => {
    expect(
      beamTips(
        [
          [0, 100],
          [20, 100],
          [40, 100],
        ],
        true,
        28,
        24,
      ),
    ).toEqual([72, 72, 72])
    expect(
      beamTips(
        [
          [0, 100],
          [20, 100],
        ],
        false,
        28,
        24,
      ),
    ).toEqual([128, 128])
  })
  it('limits the slope to 1/4 and keeps the shortest stem at its minimum', () => {
    // rising a lot over 10 px: slope −1/4, the beam moved up until the high head's stem is 24 long
    expect(
      beamTips(
        [
          [0, 100],
          [10, 60],
        ],
        true,
        28,
        24,
      ),
    ).toEqual([38.5, 36])
    // a middle head higher than both ends pushes the beam up
    expect(
      beamTips(
        [
          [0, 100],
          [10, 70],
          [20, 100],
        ],
        true,
        28,
        24,
      ),
    ).toEqual([46, 46, 46])
  })
})
describe('staff pages', () => {
  it('fill up to the most bars, fewer where the syllables do not fit on one row', () => {
    // bars 2 and 3 are dense: together with a neighbour they do not fit
    const dense = (b: number) => b === 2 || b === 3
    const fits = (first: number, count: number) => count === 1 || !Array.from({ length: count }, (_, i) => first + i).some(dense)
    expect(splitPages(7, 2, fits)).toEqual([
      [0, 2],
      [2, 1],
      [3, 1],
      [4, 2],
      [6, 1],
    ])
  })
  it('find the page of a song time', () => {
    const pages: [number, number][] = [
      [0, 2],
      [2, 1],
      [3, 2],
    ]
    const bars = [0, 2, 4, 6, 8]
    expect(pageAt(pages, bars, -5)).toEqual([0, 2])
    expect(pageAt(pages, bars, 3.9)).toEqual([0, 2])
    expect(pageAt(pages, bars, 4)).toEqual([2, 1])
    // a seek to a bar start lands a hair before it (audio time rounding): still that bar's page
    expect(pageAt(pages, bars, 3.999999)).toEqual([2, 1])
    expect(pageAt(pages, bars, 9)).toEqual([3, 2])
  })
})

describe('note colour', () => {
  it('takes the role colour when given, else accent for mine and other for the rest', () => {
    expect(noteColour('lena', false, { lena: '#123456' })).toBe('#123456')
    expect(noteColour('lena', true, { lena: '#123456' })).toBe('#123456')
    expect(noteColour('lena', true, { vater: '#123456' })).toBe(COLORS.accent)
    expect(noteColour('lena', false)).toBe(COLORS.other)
  })
})

describe('singers', () => {
  it('names everyone on an onset, so a part stored once per role keeps one name per run', () => {
    const note = (start: number, role: string) => ({ start, role }) as Note
    const [a1, m1, a2, solo] = [note(0, 'anna'), note(0, 'mutter'), note(1, 'anna'), note(2, 'anna')]
    const who = singers([a1, m1, a2, note(1, 'mutter'), solo], { anna: 'Anna', mutter: 'Mutter' })
    expect([who(a1), who(m1), who(a2)]).toEqual(['Anna & Mutter', 'Anna & Mutter', 'Anna & Mutter'])
    expect(who(solo)).toBe('Anna')
  })
})

describe('staff playhead', () => {
  // bar line at 0 s / 40 px, onsets at 0 s / 60 px and 1 s / 200 px, page end 2 s / 300 px
  const points: [number, number][] = [
    [0, 40],
    [0, 60],
    [1, 200],
    [2, 300],
  ]
  it('sits on an onset at its time and moves linearly to the next', () => {
    expect(playheadX(points, 0)).toBe(60)
    expect(playheadX(points, 0.5)).toBe(130)
    expect(playheadX(points, 1)).toBe(200)
    expect(playheadX(points, 1.5)).toBe(250)
  })
  it('stays inside the page', () => {
    expect(playheadX(points, -1)).toBe(40)
    expect(playheadX(points, 5)).toBe(300)
  })
  it('puts a sung note at its own start, not where the bar grid would put its beat', () => {
    // bars 0 s and 2 s; an upbeat on beat 3.5 sung late at 1.9 s (the grid says 1.75 s), a rest on beat 2
    const note = (start: number, bar: number, beat: number) =>
      ({ start, end: start + 0.1, midi: 60, syllable: 'x', role: 'chor', phrase: 0, bar, beat, dur: 0.5 }) as Note
    const song = { timeSig: [4, 4], bars: [0, 2, 4], notes: [] } as unknown as Song
    const [a, b] = [note(0.1, 0, 0), note(1.9, 0, 3.5)]
    const content = {
      bars: [0],
      notes: [a, b],
      onsets: [
        { bar: 0, beat: 0, here: [a] },
        { bar: 0, beat: 2, here: [] },
        { bar: 0, beat: 3.5, here: [b] },
      ],
      lyric: [],
    }
    const L = { startX: 0, xs: [10, 50, 90], barX: [0], barW: [100] } as unknown as Parameters<typeof pagePoints>[2]
    expect(pagePoints(song, content, L).map(([t]) => t)).toEqual([0, 0.1, 1, 1.9, 2])
  })
})

/** A 2D context that records every method call; enough for the draw functions, which only call and set. */
const recorder = () => {
  const calls: [string, unknown[]][] = []
  const canvas = { clientWidth: 400, clientHeight: 200, width: 0, height: 0 }
  const ctx = new Proxy({ canvas } as Record<string | symbol, unknown>, {
    get: (o, k) =>
      k in o
        ? o[k]
        : (...a: unknown[]) => {
            calls.push([String(k), a])
            return k === 'measureText' ? { width: Math.max(10, 7 * String(a[0]).length) } : undefined // ~7 px a character, like 12 px text
          },
    set: (o, k, v) => {
      o[k] = v
      return true
    },
  }) as unknown as CanvasRenderingContext2D
  return { ctx, calls }
}

describe('piano roll', () => {
  it('draws no bar for a spoken note and sizes the rows by the sung notes, but shows its syllable', () => {
    const n = (start: number, midi: number, syllable: string, spoken?: boolean) =>
      ({ start, end: start + 1, midi, syllable, role: 'clara', phrase: 0, bar: 0, beat: start, dur: 1, spoken }) as Note
    const song = { notes: [n(1, 60, 'la'), n(2, 71, 'rap', true)], bars: [0], timeSig: [4, 4] } as unknown as Song
    const { ctx, calls } = recorder()
    drawRoll(ctx, { song, roles: ['clara'], names: {}, t: 0.5, frames: [], tolerance: 50 }) // before both: no elapsed fill
    expect(calls.filter(([k]) => k === 'roundRect')).toHaveLength(1)
    const texts = calls.filter(([k]) => k === 'fillText').map(([, a]) => a[0])
    expect(texts).toContain('rap')
    expect(texts.length - 2).toBe(10) // row labels: 60 ± 2 padded to 10 rows; with the spoken 71 it would be 16
  })
  const mineAt = (start: number, midi: number, phrase: number) =>
    ({ start, end: start + 1, midi, syllable: '', role: 'clara', phrase, bar: 0, beat: start, dur: 1 }) as Note
  const labels = (calls: [string, unknown[]][]) => calls.filter(([k]) => k === 'fillText').length
  it('spans every note of my phrases in view, also those still outside the window', () => {
    const song = { notes: [mineAt(1, 60, 0), mineAt(20, 72, 0), mineAt(30, 84, 1)], bars: [0], timeSig: [4, 4] } as unknown as Song
    const { ctx, calls } = recorder()
    drawRoll(ctx, { song, roles: ['clara'], names: {}, t: 0.5, frames: [], tolerance: 50 })
    expect(labels(calls)).toBe(10) // 60…72 ± 2 = 17 rows, over 12: only the 10 without sharp; phrase 1 (84) not in view
  })
  it('draws the sung line in the octave given for the song, not folded per note', () => {
    const song = { notes: [mineAt(1, 67, 0)], bars: [0], timeSig: [4, 4] } as unknown as Song
    const frames = [{ t: 1.5, at: 1.5, midi: 49, clarity: 1, rms: 0.1 }] // 18 below: folded per note it would be 73
    const { ctx, calls } = recorder()
    drawRoll(ctx, { song, roles: ['clara'], names: {}, t: 1.5, frames, tolerance: 50, octave: 12 })
    const dot = calls.find(([k]) => k === 'arc')![1]
    expect(dot[1]).toBeCloseTo((71 - 61 + 0.5) * (178 / 13)) // 61 is the 3rd row from the bottom of 59…71 (widened by the sung 61)
  })
  it('widens the rows while a sung pitch outside them is in view', () => {
    const song = { notes: [mineAt(3, 67, 0)], bars: [0], timeSig: [4, 4] } as unknown as Song
    const frames = [{ t: 1.5, at: 1.5, midi: 61, clarity: 1, rms: 0.1 }] // under 62…71
    const rows = (t: number) => {
      const { ctx, calls } = recorder()
      drawRoll(ctx, { song, roles: ['clara'], names: {}, t, frames, tolerance: 50, octave: 0 })
      return labels(calls)
    }
    expect(rows(2)).toBe(8) // 59…71: 13 rows, labelled without sharps
    expect(rows(4)).toBe(10) // 1.5 s left the window (starts at 2.33)
  })
  it('finds the frames of a take in the window, also where the times step back a hair', () => {
    expect(inWindow([0, 1, 2, 2.97, 3, 4], 2, 3)).toEqual([2, 3, 4])
    expect(inWindow([0, 1, 2.02, 1.98, 2.5, 4], 2, 3)).toEqual([2, 4])
    expect(inWindow([], 2, 3)).toEqual([])
  })
  it('draws older takes thin under the newest, hides level 4 and more', () => {
    const song = { notes: [mineAt(1, 67, 0)], bars: [0, 2, 4, 6], timeSig: [4, 4] } as unknown as Song
    const take = (k: number) => ({ from: 0, to: 2, t: [1, 1.5], midi: [67 + k / 10, 67 + k / 10] })
    const { ctx, calls } = recorder()
    drawRoll(ctx, { song, roles: ['clara'], names: {}, t: 2, frames: [], takes: [0, 1, 2, 3, 4].map(take), tolerance: 50, octave: 0 })
    const strokes = calls.filter(([k]) => k === 'stroke').length
    expect(strokes).toBe(1 + 1 + 3 + 2 + 1) // rows, bar lines, levels 3…1, outline and white of level 0, playhead
  })
  it('eases into the zoom instead of jumping', () => {
    const song = { notes: [mineAt(3, 67, 0)], bars: [0], timeSig: [4, 4] } as unknown as Song
    const out = [{ t: 3.4, at: 3.4, midi: 61, clarity: 1, rms: 0.1 }]
    const { ctx, calls } = recorder()
    const now = vi.spyOn(performance, 'now')
    const rows = (ms: number, frames: typeof out) => {
      now.mockReturnValue(ms)
      calls.length = 0
      drawRoll(ctx, { song, roles: ['clara'], names: {}, t: 3.4, frames, tolerance: 50, octave: 0 })
      return labels(calls)
    }
    expect(rows(0, [])).toBe(10)
    expect(rows(16, out)).toBe(10) // one animation frame in: still close to 62…71
    expect(rows(1000, out)).toBe(8) // 59…71, no sharps
    now.mockRestore()
  })
  it('draws a bar line at each bar start in view', () => {
    // 400 px: 5.56 s window, t = 3 shows 1.33…6.89 s, so the bars at 2, 4 and 6 s
    const song = { notes: [], bars: [0, 2, 4, 6, 8, 10], timeSig: [4, 4] } as unknown as Song
    const { ctx, calls } = recorder()
    drawRoll(ctx, { song, roles: ['clara'], names: {}, t: 3, frames: [], tolerance: 50 })
    const verticals = calls.flatMap(([k, a], i) =>
      k === 'moveTo' && calls[i + 1][0] === 'lineTo' && calls[i + 1][1][0] === a[0] ? [Math.round(a[0] as number)] : [],
    )
    expect(verticals).toEqual([48, 192, 336, 120]) // three bar lines, then the playhead at 30 %
  })
  it('browsing: the view time stands at 30 %, the playhead moves with the notes, rollTimeAt maps back', () => {
    const song = { notes: [], bars: [0], timeSig: [4, 4] } as unknown as Song
    const { ctx, calls } = recorder()
    drawRoll(ctx, { song, roles: ['clara'], names: {}, t: 3, view: 5, frames: [], tolerance: 50 })
    const px = 400 / rollWindow(400) // 72 px per second
    const head = calls.findLast(([k]) => k === 'moveTo')![1][0] as number
    expect(head).toBeCloseTo(120 - 2 * px) // 2 s left of the spot
    expect(rollTimeAt(400, 5, head)).toBeCloseTo(3)
    expect(rollTimeAt(400, 5, 120)).toBeCloseTo(5)
  })
})

describe('scrolling staff', () => {
  const n = (start: number, bar: number, beat: number) =>
    ({ start, end: start + 1, midi: 67, syllable: 'la', role: 'chor', phrase: 0, bar, beat, dur: 1 }) as Note
  const song = {
    id: 'x',
    key: 'C',
    timeSig: [4, 4],
    bars: [0, 4, 8, 12],
    notes: [n(0, 0, 0), n(2, 0, 2), n(4, 1, 0), n(8, 2, 0)],
    phrases: [],
    sections: [],
  } as unknown as Song
  /** Playhead x, head xs and bar line xs drawn at `t`. */
  const frame = (t: number) => {
    const { ctx, calls } = recorder()
    const shown = drawStaff(ctx, { song, roles: ['chor'], names: {}, t, frames: [], tolerance: 50, scroll: true })
    const s = 200 / 112
    const at = (k: string, y: number) => calls.filter(([c, a]) => c === k && Math.abs((a[1] as number) - y) < 1e-6).map(([, a]) => a[0] as number)
    return {
      shown,
      playhead: at('moveTo', 22 * s),
      heads: calls.filter(([k]) => k === 'ellipse').map(([, a]) => a[0] as number),
      barLines: at('moveTo', 30 * s).filter((x) => x > 4), // the top staff line starts at 4
      clef: calls.find(([c, a]) => c === 'fillText' && a[0] === '\u{1D11E}')![1][1] as number,
    }
  }
  it('keeps the playhead still and moves notes and bar lines past it', () => {
    const [a, b] = [frame(1), frame(3)]
    expect(a.playhead).toEqual(b.playhead)
    expect(b.heads[0]).toBeLessThan(a.heads[0])
    expect(b.barLines[0]).toBeLessThan(a.barLines[0])
  })
  it('shows the next bar before the playhead gets there', () => {
    expect(frame(3).shown).toEqual([0, 2]) // playhead in bar 0, bar 1 in view
  })
  it('clef scrolls away with the row', () => {
    expect(frame(6).clef).toBeLessThan(frame(0).clef)
    expect(frame(-1).clef).toBeGreaterThan(0) // whole before the song starts
  })
  it('browsing: the view time stands at the playhead spot, staffTimeAt maps back, the playhead goes out of view', () => {
    const at = (t: number, view: number) => {
      const { ctx, calls } = recorder()
      drawStaff(ctx, { song, roles: ['chor'], names: {}, t, view, frames: [], tolerance: 50, scroll: true })
      const xs = calls.filter(([c, a]) => c === 'moveTo' && Math.abs((a[1] as number) - 22 * (200 / 112)) < 1e-6).map(([, a]) => a[0] as number)
      return { ctx, playhead: xs }
    }
    const spot = frame(3).playhead[0]
    const { ctx, playhead } = at(4.2, 5)
    expect(playhead[0]).toBeLessThan(spot) // 0.8 s back, left of the spot
    expect(staffTimeAt(ctx, song, ['chor'], 5, spot)).toBeCloseTo(5)
    expect(staffTimeAt(ctx, song, ['chor'], 5, playhead[0])).toBeCloseTo(4.2)
    expect(at(0, 14).playhead).toEqual([]) // far out of view: not drawn at the edge
  })
})

describe('staff arcs', () => {
  const n = (beat: number, flags: Partial<Note> = {}, bar = 0) =>
    ({ start: bar * 4 + beat, end: bar * 4 + beat + 1, midi: 67, syllable: 'la', role: 'chor', phrase: 0, bar, beat, dur: 1, ...flags }) as Note
  /** Arcs drawn on the page at `t`, one bar per page. */
  const arcs = (notes: Note[], t = 0) => {
    const song = { id: 'x', key: 'C', timeSig: [4, 4], bars: [0, 4, 8], notes, phrases: [], sections: [] } as unknown as Song
    const { ctx, calls } = recorder()
    drawStaff(ctx, { song, roles: ['chor'], names: {}, t, frames: [], tolerance: 50, bars: 1 })
    return calls.filter(([k]) => k === 'bezierCurveTo').length // quarters: no flags, so every curve is an arc
  }
  it('draws one arc from a slur or tie note to the next note of its role', () => {
    expect(arcs([n(0, { slur: true }), n(1), n(2)])).toBe(1)
    expect(arcs([n(0, { tie: true }), n(1), n(2)])).toBe(1)
    expect(arcs([n(0), n(1), n(2)])).toBe(0)
  })
  it('leads an arc to the note starting at its end, not to an overlapping note that starts earlier', () => {
    const [tie, early, cont] = [n(0, { tie: true }), n(0.5), n(1)]
    expect(arcTarget([tie, early, cont], 0)).toBe(2)
    expect(arcTarget([tie], 0)).toBe(-1)
  })
  it('runs a tie over a page turn out at the page end and in at the next page start', () => {
    const notes = [n(3, { tie: true }), n(0, {}, 1), n(1, {}, 1)]
    expect(arcs(notes, 0)).toBe(1)
    expect(arcs(notes, 4.5)).toBe(1)
  })
})

describe('staff beams', () => {
  const n = (beat: number, dur: number) => ({ start: beat, end: beat + dur, midi: 67, syllable: '', role: 'chor', phrase: 0, bar: 0, beat, dur }) as Note
  /** Flag curves (no slurs or ties here) and fills (heads, dots, beams) drawn before the first note, one bar per page. */
  const drawn = (notes: Note[]) => {
    const song = { id: 'x', key: 'C', timeSig: [4, 4], bars: [0, 4], notes, phrases: [], sections: [] } as unknown as Song
    const { ctx, calls } = recorder()
    drawStaff(ctx, { song, roles: ['chor'], names: {}, t: -1, frames: [], tolerance: 50, bars: 1 })
    return { flags: calls.filter(([k]) => k === 'bezierCurveTo').length, fills: calls.filter(([k]) => k === 'fill').length }
  }
  it('draws two eighths of one beat with one beam and no flags', () => {
    expect(drawn([n(0, 0.5), n(0.5, 0.5)])).toEqual({ flags: 0, fills: 2 + 1 }) // 2 heads, 1 beam
  })
  it('keeps the flags of eighths across a beat', () => {
    expect(drawn([n(0.5, 0.5), n(1, 0.5)])).toEqual({ flags: 2, fills: 2 })
  })
  it('gives a dotted eighth and its sixteenth a beam and a stub', () => {
    expect(drawn([n(0, 0.75), n(0.75, 0.25)])).toEqual({ flags: 0, fills: 2 + 1 + 2 }) // 2 heads, dot, beam, stub
  })
  it('gives neighbouring sixteenths one second beam', () => {
    expect(drawn([n(0, 0.5), n(0.5, 0.25), n(0.75, 0.25)])).toEqual({ flags: 0, fills: 3 + 2 }) // 3 heads, beam, second beam
  })
})

describe('staff hyphens', () => {
  const n = (beat: number, syllable: string, bar = 0) =>
    ({ start: bar * 4 + beat, end: bar * 4 + beat + 1, midi: 67, syllable, role: 'chor', phrase: 0, bar, beat, dur: 1 }) as Note
  /** Texts and their x at `t`, one bar per page unless `view` says otherwise. */
  const texts = (notes: Note[], t = 0, view: object = { bars: 1 }) => {
    const song = { id: 'x', key: 'C', timeSig: [4, 4], bars: [0, 4, 8], notes, phrases: [], sections: [] } as unknown as Song
    const { ctx, calls } = recorder()
    drawStaff(ctx, { song, roles: ['chor'], names: {}, t, frames: [], tolerance: 50, ...view })
    return calls.filter(([k]) => k === 'fillText').map(([, a]) => [a[0], a[1]] as [string, number])
  }
  it('draws a syllable without its hyphen and the hyphen between it and the next syllable', () => {
    const got = texts([n(0, 'Nie-'), n(2, 'mand')])
    const x = (s: string) => got.find(([t]) => t === s)![1]
    expect(got.map(([t]) => t)).not.toContain('Nie-')
    expect(x('-')).toBeGreaterThan(x('Nie'))
    expect(x('-')).toBeLessThan(x('mand'))
  })
  it('draws the hyphen after the syllable when the word goes on on the next page', () => {
    const got = texts([n(3, 'Hir-'), n(0, 'ten', 1)])
    expect(got.map(([t]) => t)).toEqual(expect.arrayContaining(['Hir', '-']))
  })
  it('scrolling: a tight hyphen gets just its own width between the syllables, no space around it', () => {
    const short = (beat: number, syllable: string) => ({ ...n(beat, syllable), end: beat + 0.25, dur: 0.25 })
    const got = texts([short(0, 'Weihnachts-'), short(0.25, 'baumschmuck')], 0, { scroll: true })
    const x = (s: string) => got.find(([t]) => t === s)![1]
    // the recorder measures 7 px a character, at least 10: half of each syllable plus the dash
    expect(x('baumschmuck') - x('Weihnachts')).toBeCloseTo(70 / 2 + 77 / 2 + 10)
    expect(x('-')).toBeGreaterThan(x('Weihnachts'))
    expect(x('-')).toBeLessThan(x('baumschmuck'))
  })
  it('leaves the hyphen out where it does not fit, on a squeezed page', () => {
    const many = Array.from({ length: 16 }, (_, i) => ({ ...n(i / 4, 'Weihnachts-'), end: i / 4 + 0.25, dur: 0.25 }))
    expect(texts(many).filter(([t]) => t === '-')).toHaveLength(1) // only after the last, whose word goes on off the page
  })
})

describe('roll window and lyric strip', () => {
  it('shows 5 s on a phone, more on a wider canvas, at most 8 s', () => {
    expect(rollWindow(320)).toBe(5)
    expect(rollWindow(504)).toBe(7)
    expect(rollWindow(1200)).toBe(8)
  })
  it('keeps every syllable at its note, pushed right only where it would touch the previous one', () => {
    expect(lyricXs([0, 50, 60, 200], [30, 30, 30, 10], 6)).toEqual([0, 50, 86, 200])
  })
})

describe('roll layout', () => {
  it('spans my notes in view ±2 semitones', () => {
    expect(rowRange([60, 72])).toEqual([58, 74])
  })

  it('keeps at least 10 rows, centred', () => {
    expect(rowRange([67])).toEqual([62, 71])
    expect(rowRange([67, 69])).toEqual([63, 72])
    expect(rowRange([])).toEqual([62, 71])
  })

  it('widens to hold sung pitches with two semitones to spare, ignoring those over an octave off the centre', () => {
    expect(zoomRange([62, 71], [])).toEqual([62, 71])
    expect(zoomRange([62, 71], [64, 69.4])).toEqual([62, 71])
    expect(zoomRange([62, 71], [70.5])).toEqual([62, 73])
    expect(zoomRange([62, 71], [73.2, 61])).toEqual([59, 75])
    expect(zoomRange([62, 71], [40])).toEqual([62, 71]) // a detector slip
    expect(zoomRange([40, 80], [61])).toEqual([40, 80]) // a wide phrase never shrinks
  })

  const n = (start: number, end: number, midi: number) => ({ start, end, midi }) as Note
  const mine = [n(1, 2, 62), n(3, 4, 70)]

  it('votes for the octave that puts a sung pitch with my sounding note', () => {
    expect(octaveVote(50.3, 1.5, mine)).toBe(12)
    expect(octaveVote(74, 1.5, mine)).toBe(-12)
    expect(octaveVote(63, 1.5, mine)).toBe(0)
    expect(octaveVote(58, 3.5, mine)).toBe(12)
    expect(octaveVote(58, 2.5, mine)).toBeNull() // between notes: no vote
  })

  it('folds a sung pitch into the octave of the target at that time', () => {
    expect(foldToTargetOctave(50.3, 1.5, mine)).toBeCloseTo(62.3)
    expect(foldToTargetOctave(74, 1.5, mine)).toBe(62)
    expect(foldToTargetOctave(68, 1.5, mine)).toBe(68) // 6 above stays rather than jumping down
    expect(foldToTargetOctave(55.5, 1.5, mine)).toBeCloseTo(67.5)
    expect(foldToTargetOctave(58, 3.5, mine)).toBe(70)
  })

  it('folds between notes to the nearest one in time', () => {
    expect(foldToTargetOctave(58, 2.4, mine)).toBe(58) // nearer the 62, and 58 is already in its octave
    expect(foldToTargetOctave(46, 2.8, mine)).toBe(70)
    expect(foldToTargetOctave(46, 0, mine)).toBe(58)
  })

  it('leaves the pitch alone without any note', () => {
    expect(foldToTargetOctave(46, 0, [])).toBe(46)
  })

  it('folds against the notes near the window as against all of them, ties included', () => {
    const all = [n(0, 1, 50), n(0.5, 1, 60), n(2, 3, 62), n(2, 3, 74), n(5, 6, 70)] // two end at 1, two start at 2
    const near = nearWindow(all, 1.2, 1.8)
    expect(near).toEqual([all[0], all[2]])
    for (const t of [1.2, 1.35, 1.5, 1.65, 1.8]) for (const m of [46, 58, 74]) expect(foldToTargetOctave(m, t, near)).toBe(foldToTargetOctave(m, t, all))
  })

  // frames every 5 ms from 0, one midi per piece of [midi, seconds]
  const run = (...pieces: [number | null, number][]) =>
    pieces.flatMap(([midi, s]) => Array.from({ length: Math.round(s / 0.005) }, () => midi)).map((midi, i) => ({ t: i * 0.005, midi }))

  it('folds a short octave slip of the detector back onto the held note', () => {
    const out = foldSlips(run([62.3, 0.5], [74.2, 0.2], [62.1, 0.5]))
    expect(out.slice(100, 140).every((m) => Math.abs(m! - 62.2) < 1e-9)).toBe(true)
    expect(out[0]).toBe(62.3)
    expect(out.at(-1)).toBe(62.1)
  })

  it('folds a slip at the start of a stretch onto what follows', () => {
    expect(foldSlips(run([50, 0.05], [62, 0.5]))[0]).toBe(62)
  })

  it('keeps a real leap and a new start after a break', () => {
    expect(foldSlips(run([62, 0.5], [74, 0.4])).at(-1)).toBe(74)
    expect(foldSlips(run([62, 0.5], [null, 0.02], [74, 0.1])).at(-1)).toBe(74)
  })
})
