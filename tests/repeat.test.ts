import { expect, it } from 'vitest'
import { ownSpans, sectionWords, trimSection } from '../src/app/repeat'
import type { Note } from '../src/core/content'

const note = (start: number, end: number): Note => ({ midi: 74, start, end, role: 'clara', phrase: 0, syllable: 'la', bar: 0, beat: 0, dur: 1 })
const bars = Array.from({ length: 30 }, (_, i) => i * 2)

it('own spans less than one bar apart merge, wider gaps stay', () => {
  const song = { bars, notes: [note(10, 14), note(15, 20), note(26, 30)] }
  expect(ownSpans(song, ['clara'])).toEqual([
    { start: 10, end: 20 },
    { start: 26, end: 30 },
  ])
})

it('the gap is measured against the bar that holds its start', () => {
  const song = { bars: [0, 4, 6, 8, 10, 12, 14, 16], notes: [note(0, 3.5), note(5, 6.5), note(8.5, 9), note(10.5, 12)] }
  // gap 3.5-5 lies in a 4 s bar (merge); gap 6.5-8.5 in a 2 s bar (gap 2, not below one bar); gap 9-10.5 merges
  expect(ownSpans(song, ['clara'])).toEqual([
    { start: 0, end: 6.5 },
    { start: 8.5, end: 12 },
  ])
})

it('a section keeps at most 2.5 s of pause at each end', () => {
  const song = { notes: [note(20, 22), note(30, 32)] }
  expect(trimSection(song, { start: 10, end: 50 })).toEqual({ start: 17.5, end: 34.5 })
  expect(trimSection(song, { start: 19, end: 33 })).toEqual({ start: 19, end: 33 })
  expect(trimSection({ notes: [] }, { start: 10, end: 50 })).toEqual({ start: 10, end: 50 })
})

it('an empty role set has no spans', () => {
  expect(ownSpans({ bars, notes: [note(10, 14)] }, [])).toEqual([])
})

it('section words: my part where I sing, else the first voice; syllables joined, cut after a few words', () => {
  const sung = (start: number, role: string, syllable: string): Note => ({ ...note(start, start + 0.5), role, syllable })
  const song = { notes: [sung(10, 'tom', 'Hal-'), sung(10.5, 'clara', 'Seht'), sung(11, 'tom', 'lo'), sung(11.5, 'clara', 'her'), sung(30, 'tom', 'spät')] }
  expect(sectionWords(song, ['clara'], { start: 10, end: 20 })).toBe('Seht her')
  expect(sectionWords(song, ['lena'], { start: 10, end: 20 })).toBe('Hallo')
  expect(sectionWords(song, ['lena'], { start: 40, end: 50 })).toBe('')
  const long = { notes: 'a b c d e f g'.split(' ').map((w, i) => sung(i, 'tom', w)) }
  expect(sectionWords(long, [], { start: 0, end: 10 }, 3)).toBe('a b c …')
  const split = { notes: [sung(0, 'tom', 'ap-'), sung(1, 'tom', 'pear.'), sung(2, 'tom', 'For'), sung(3, 'tom', 'to-'), sung(4, 'tom', 'day')] }
  expect(sectionWords(split, [], { start: 1, end: 10 })).toBe('For today') // starts inside "appear."
})
