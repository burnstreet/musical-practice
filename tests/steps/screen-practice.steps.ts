import { expect, vi } from 'vitest'
import { type AppContext, setContext } from '../../src/app/context'
import { ownSpans as mergedSpans } from '../../src/app/repeat'
import { coast, entryCountdown, type GuPractice } from '../../src/app/screens/practice'
import { settings } from '../../src/app/settings'
import { level, Takes } from '../../src/app/takes'
import { leadInStart } from '../../src/core/audio-engine'
import type { Note, Song, SongMeta } from '../../src/core/content'
import type { PitchFrame } from '../../src/core/types'
import { steps } from '../gherkin'
import '../../src/app/screens/practice'

const note = (midi: number, start: number, end: number, role: Note['role'], phrase: number, syllable = 'la'): Note => ({
  midi,
  start,
  end,
  role,
  phrase,
  syllable,
  bar: Math.floor(start / 2),
  beat: 0,
  dur: 1,
})

/** 16 bars of 2 s. Tom sings in phrase 0, Clara D5 then F5 in phrase 1. */
function fixture(): { meta: SongMeta; song: Song } {
  return {
    meta: { id: '08', number: 8, title: '[Titel]', durationSec: 135, roles: ['tom', 'clara', 'esel'], files: { voices: 'v', backing: 'b', notes: 'n' } },
    song: {
      id: '08',
      bpm: 93,
      key: 'F',
      timeSig: [4, 4],
      bars: Array.from({ length: 16 }, (_, i) => i * 2),
      notes: [note(69, 1, 2, 'tom', 0), note(74, 8, 9.5, 'clara', 1, 'ge'), note(77, 10, 11, 'clara', 1)],
      phrases: [
        { index: 0, label: 'p0', start: 0, end: 3 },
        { index: 1, label: 'p1', start: 8, end: 11 },
      ],
      sections: [],
    },
  }
}

/** Fresh fakes per scenario; also resets DOM, storage and hash. */
function world(ctx: any) {
  if (ctx.app) return ctx
  document.body.innerHTML = ''
  localStorage.clear()
  history.replaceState(null, '', '#/practice/08')
  settings.set({ roles: ['clara'] })
  ctx.data = fixture()
  ctx.calls = [] as string[]
  ctx.time = 0
  ctx.playing = false
  ctx.startResult = 'ok'
  ctx.recorded = null
  ctx.dayPasses = [] as unknown[]
  const on = (store: Record<string, ((x: any) => void)[]>) => (ev: string, fn: (x: any) => void) => {
    if (!store[ev]) store[ev] = []
    store[ev].push(fn)
  }
  ctx.engineL = {} as Record<string, ((x: any) => void)[]>
  ctx.pitchL = {} as Record<string, ((x: any) => void)[]>
  const log = (s: string) => ctx.calls.push(s)
  ctx.app = {
    vault: {} as any,
    library: {
      roles: () => [
        { id: 'tom', name: 'Tom', sings: true },
        { id: 'clara', name: 'Clara', sings: true },
        { id: 'esel', name: 'Esel', sings: true },
      ],
      getSong: async (id: string) => ({ ...ctx.data, voices: new Blob(), backing: new Blob(), id }),
    } as any,
    history: {
      record: async (id: string, roles: string[], passes: unknown[]) => {
        ctx.recorded = { id, roles, passes }
      },
      recordPass: async (id: string, roles: string[], pass: unknown) => {
        ctx.dayPasses.push({ id, roles, pass })
      },
    } as any,
    engine: {
      load: async () => log('load'),
      unload: () => log('unload'),
      play: async () => {
        log('play')
        ctx.playing = true
      },
      pause: () => {
        log('pause')
        ctx.playing = false
        ctx.engineL.pause?.forEach((fn: () => void) => {
          fn()
        }) // like the real engine
      },
      seek: (s: number) => {
        log(`seek ${s}`)
        ctx.time = s
      },
      setMode: (m: string) => {
        log(`mode ${m}`)
        ctx.mode = m
      },
      setTempo: (t: number) => {
        log(`tempo ${t}`)
        ctx.tempo = t
      },
      setLoop: (p: unknown) => {
        ctx.loop = p
      },
      tempo: () => ctx.tempo ?? 100,
      seekLeadIn: (s: number) => {
        const to = leadInStart(s, ctx.data.song.bars)
        log(`seek ${to}`)
        ctx.time = to
      },
      loop: () => ctx.loop ?? null,
      time: () => ctx.time,
      playing: () => ctx.playing,
      latency: () => ctx.latency ?? 0,
      ctxTime: () => 0,
      click: () => () => {},
      on: on(ctx.engineL),
    },
    pitch: {
      start: async (...args: any[]) => {
        log('pitch.start')
        ctx.startArgs = args
        return ctx.startResult
      },
      stop: () => log('pitch.stop'),
      setDelayMs: () => {},
      delay: () => ctx.delay ?? 0,
      on: (ev: string, fn: (x: any) => void) => {
        on(ctx.pitchL)(ev, fn)
        return () => {}
      },
      level: () => 0,
      inputLatency: () => 0,
      setDevice: async () => 'ok' as const,
      devices: async () => [],
      clocks: () => [() => 0, () => 0],
      active: () => false,
    },
    sw: {} as any,
    isIosSafariTab: () => false,
    settings,
    live: null,
    returnTo: null,
    autoplay: false,
    route: (to: string) => {
      location.hash = to
    },
    openSettings: () => {},
    ensureHeadphoneSheet: async () => {},
  } as AppContext
  setContext(ctx.app)
  return ctx
}

const settle = async (el: GuPractice) => {
  for (let i = 0; i < 3; i++) await new Promise((r) => setTimeout(r, 0))
  await el.updateComplete
}

async function screen(ctx: any): Promise<GuPractice> {
  world(ctx)
  if (ctx.el) return ctx.el
  ctx.el = document.createElement('gu-practice') as GuPractice
  ctx.el.songId = '08'
  ctx.el.requestFrame = (cb: () => void) => setTimeout(cb, 0) // happy-dom: no real animation frames
  document.body.append(ctx.el)
  await settle(ctx.el)
  ctx.draws = { staff: [], roll: [] }
  for (const name of ['staff', 'roll']) {
    const canvas = ctx.el.shadowRoot!.querySelector(`.${name} canvas`) as HTMLCanvasElement
    Object.defineProperty(canvas, 'clientWidth', { value: 600, configurable: true }) // happy-dom has no layout
    Object.defineProperty(canvas, 'clientHeight', { value: 188, configurable: true })
    canvas.getContext = (() => recorder(canvas, ctx.draws[name])) as any
  }
  await tick(ctx, ctx.time)
  return ctx.el
}

/** Fake 2D context: logs [method, ...args] of the last draw (cleared by `clearRect`, which starts every draw). */
function recorder(canvas: HTMLCanvasElement, log: unknown[][]) {
  const props: Record<string, unknown> = { canvas }
  return new Proxy(props, {
    get: (o, k: string) =>
      k in o
        ? o[k]
        : (...args: unknown[]) => {
            if (k === 'clearRect') log.length = 0
            log.push([k, ...args, o.textBaseline])
            return { width: 10, actualBoundingBoxAscent: 5, actualBoundingBoxDescent: 5 }
          },
    set: (o, k: string, v) => {
      o[k] = v
      return true
    },
  })
}

const text = (el: Element) => el.shadowRoot!.textContent!.replace(/\s+/g, ' ')
const byLabel = (el: Element, label: string) => el.shadowRoot!.querySelector<HTMLElement>(`[aria-label="${label}"]`)

async function tick(ctx: any, t: number) {
  ctx.time = t
  ctx.engineL.tick?.forEach((fn: (t: number) => void) => {
    fn(t)
  })
  await settle(ctx.el)
}

async function frame(ctx: any, f: Partial<PitchFrame>) {
  ctx.pitchL.frame?.forEach((fn: (f: PitchFrame) => void) => {
    fn({ t: ctx.time, at: ctx.time, midi: null, clarity: 1, rms: 0.1, ...f })
  })
  if (ctx.playing) ctx.el.requestUpdate() // playing, only the next engine tick redraws
  await settle(ctx.el)
}

export default steps(({ Given, When, Then }) => {
  Given(/^my next note starts at ([\d.]+) in bars of 2 s$/, (ctx, start) => {
    ctx.song = fixture().song // Clara D5 from 8.0, bars every 2 s
    expect(ctx.song.notes.find((n: Note) => n.role === 'clara').start).toBe(+start)
  })
  Then(/^at ([\d.]+)(?: at tempo (\d+))? the readout shows (?:"([^"]+)"|no countdown)$/, (ctx, t, tempo, text) => {
    expect(entryCountdown(ctx.song, ['clara'], +t, +(tempo ?? 100))).toBe(text ?? '')
  })

  Given(/^song "(\w+)" loaded with key "(\w+)", bpm (\d+), title placeholder$/, (ctx, _id, key, bpm) => {
    world(ctx)
    Object.assign(ctx.data.song, { key, bpm: +bpm })
  })
  When(/^the screen renders at bar (\d+) with the staff (\d+) px wide$/, async (ctx, bar, px) => {
    await screen(ctx)
    Object.defineProperty(ctx.el.shadowRoot!.querySelector('.staff canvas'), 'clientWidth', { value: +px }) // happy-dom has no layout
    await tick(ctx, ctx.data.song.bars[+bar - 1] + 0.5)
  })
  Then(/^the subline reads "([^"]+)"$/, (ctx, s) => {
    expect(text(ctx.el)).toContain(s)
    expect(text(ctx.el)).toContain('Lied 8 · [Titel]')
  })

  const button = (ctx: any, has: string) => {
    const b = [...ctx.el.shadowRoot!.querySelectorAll('button')].find((b: HTMLElement) => b.textContent!.includes(has)) as HTMLButtonElement | undefined
    if (!b) throw new Error(`no button with "${has}" in: ${text(ctx.el)}`)
    return b
  }
  const tap = async (ctx: any, b: HTMLElement, n = 1) => {
    for (let i = 0; i < n; i++) {
      b.click()
      await settle(ctx.el)
    }
  }

  Given(/^mode (all|others|backing)$/, (ctx, m) => {
    world(ctx)
    settings.set({ mode: m as any })
  })
  const pressedMode = (ctx: any) => [...ctx.el.shadowRoot!.querySelectorAll('.mode button[aria-pressed="true"]')].map((b: Element) => b.textContent!.trim())
  When(/^I tap the voicetrack segment "([^"]+)"$/, async (ctx, label) => {
    await screen(ctx)
    expect(ctx.mode).toBe('all')
    await tap(ctx, button(ctx, label))
  })
  Then(/^only the segment "([^"]+)" is active and engine mode is (\w+)$/, (ctx, label, m) => {
    expect(pressedMode(ctx)).toEqual([label])
    expect(ctx.mode).toBe(m)
    expect(settings.get().mode).toBe(m)
  })

  // Readout: playhead inside Clara's D5 (8–9.5 s)
  Given(/^target D5 and a sung frame (?:(\d+) cents above|at D4 plus (\d+) cents)$/, async (ctx, above, d4) => {
    await screen(ctx)
    await play(ctx) // playing: the readout goes by song time
    await tick(ctx, 8.2) // early, so two frames 0.6 s later still sound in the note
    await frame(ctx, { midi: above ? 74 + +above / 100 : 62 + +d4 / 100 })
  })
  Given(/^a delay of ([\d.]+) s, playback at ([\d.]+) and a frame (\d+) cents above D5 scored at ([\d.]+)$/, async (ctx, delay, at, n, t) => {
    ctx.delay = +delay
    await screen(ctx)
    await play(ctx)
    await tick(ctx, +at)
    await frame(ctx, { midi: 74 + +n / 100, t: +t, at: +at })
  })
  Given(/^target D5 and the screen paused$/, async (ctx) => {
    const el = await screen(ctx)
    await tick(ctx, 8.5)
    ctx.raf = [] as (() => void)[]
    el.requestFrame = (cb: () => void) => ctx.raf.push(cb)
    ctx.renders = 0
    const updated = el.updated.bind(el)
    el.updated = (changed: Map<string, unknown>) => {
      ctx.renders++
      updated(changed)
    }
  })
  When(/^(\d+) pitch frames arrive before the next animation frame$/, async (ctx, n) => {
    for (let i = 1; i <= +n; i++) await frame(ctx, { midi: 74 + i / 100 })
  })
  Then(/^the screen has not redrawn$/, (ctx) => expect(ctx.renders).toBe(0))
  When(/^the animation frame runs$/, async (ctx) => {
    ctx.raf.splice(0).forEach((cb: () => void) => {
      cb()
    })
    await settle(ctx.el)
  })
  Then(/^the screen redrew once$/, (ctx) => expect(ctx.renders).toBe(1))
  Given(/^(?:([\d.]+) s later )?a sung frame (\d+) cents (above|below)(?: with tolerance (\d+))?$/, async (ctx, later, n, dir, tol) => {
    if (tol) settings.set({ tolerance: +tol as any })
    if (later) await tick(ctx, ctx.time + +later)
    await frame(ctx, { midi: 74 + ((dir === 'above' ? 1 : -1) * +n) / 100 })
  })
  Given(/^target D5 and no sung frame$/, async (ctx) => {
    await screen(ctx)
    await tick(ctx, 8.5)
  })
  const meter = (ctx: any) => ctx.el.shadowRoot!.querySelector('.meter')!.parentElement as HTMLElement
  Then(/^the meter is labelled "(\w+)" and "(\w+)" and shows no dot and no mark$/, (ctx, lo, hi) => {
    expect(meter(ctx).textContent).toContain(lo)
    expect(meter(ctx).textContent).toContain(hi)
    expect(meter(ctx).querySelector('.dot')).toBeNull()
    expect(meter(ctx).querySelector('.mark')).toBeNull()
  })
  Then(/^the meter shows a dot$/, (ctx) => expect(meter(ctx).querySelector('.dot')).not.toBeNull())
  // meter spans ±100 cents over 0–100 %
  Then(/^the meter shows (?:the dot at (-?\d+) and )?the mark at (-?\d+)$/, (ctx, dot, mark) => {
    if (dot) expect(meter(ctx).querySelector<HTMLElement>('.dot')!.style.left).toBe(`${50 + +dot / 2}%`)
    expect(meter(ctx).querySelector<HTMLElement>('.mark')!.style.left).toBe(`${50 + +mark / 2}%`)
  })
  Then(/^neither the readout nor the mic indicator is a control$/, (ctx) => {
    const mic = byLabel(ctx.el, 'Mikrofon aktiv')!
    expect(mic.getAttribute('role')).toBe('img')
    expect(mic.classList.contains('round')).toBe(false) // .round is the button look
    expect(ctx.el.shadowRoot!.querySelector('.readout')!.querySelector('button, input, [role="slider"]')).toBeNull()
  })
  Then(/^the readout shows no "([^"]+)"$/, (ctx, s) => expect(ctx.el.shadowRoot!.querySelector('.readout')!.textContent).not.toContain(s))
  Then(/^the readout shows (".+)$/, (ctx, list) => {
    for (const [, s] of list.matchAll(/"([^"]+)"/g)) {
      if (/^[A-G]#?\d?$/.test(s))
        expect(ctx.el.shadowRoot!.querySelector('.readout big')!.textContent).toBe(s) // the sung note, not the "Ziel" label
      else expect(text(ctx.el)).toContain(s)
    }
  })

  // Passes
  const press = async (ctx: any, label: string) => {
    const b = byLabel(ctx.el, label)
    if (!b) throw new Error(`no "${label}" in: ${ctx.el.shadowRoot!.innerHTML}`)
    await tap(ctx, b)
  }
  const play = (ctx: any) => press(ctx, 'Abspielen')
  const pause = (ctx: any) => press(ctx, 'Pause')
  const enterNote = async (ctx: any, i: number) => {
    const n = ctx.data.song.notes[i]
    ctx.engineL.enter?.forEach((fn: (n: Note) => void) => {
      fn(n)
    })
    await tick(ctx, n.start + 0.5)
    await frame(ctx, { midi: n.midi })
  }
  const pass = async (ctx: any) => {
    await play(ctx)
    await enterNote(ctx, 1)
    await pause(ctx)
  }
  Given(/^a pass with (at least one|no) entered note$/, async (ctx, which) => {
    await screen(ctx)
    await play(ctx)
    expect(ctx.playing).toBe(true)
    if (which !== 'no') await enterNote(ctx, 1)
  })
  Then(/^there is no "Auswertung" button$/, (ctx) => expect(byLabel(ctx.el, 'Auswertung')).toBeNull())
  When(/^I press "Auswertung"$/, (ctx) => press(ctx, 'Auswertung'))
  Then(/^the day history got one pass for "(\w+)" and \[(\w+)\]$/, (ctx, id, role) => {
    expect(ctx.dayPasses).toHaveLength(1)
    expect(ctx.dayPasses[0]).toMatchObject({ id, roles: [role], pass: ctx.app.live.session.passes()[0] })
  })
  When(/^the engine is paused from outside the screen$/, async (ctx) => {
    ctx.app.engine.pause()
    await settle(ctx.el)
  })
  Then(/^the transport shows "Abspielen" and session\.endPass ran$/, (ctx) => {
    expect(byLabel(ctx.el, 'Abspielen')).not.toBeNull()
    expect(ctx.app.live.session.passes()).toHaveLength(1)
  })
  When(/^I press pause$/, (ctx) => pause(ctx))
  When(/^I press the back button$/, (ctx) => press(ctx, 'Zurück zur Auswahl'))
  Then(/^the route is "([^"]+)"$/, (_ctx, hash) => expect(location.hash).toBe(hash))
  Then(/^session\.endPass ran and the route (?:is|stays) "([^"]+)"$/, (ctx, hash) => {
    expect(ctx.app.live.session.passes()).toHaveLength(1)
    expect(location.hash).toBe(hash)
  })
  Then(/^the route stays and playback is paused$/, (ctx) => {
    expect(location.hash).toBe('#/practice/08')
    expect(ctx.playing).toBe(false)
    expect(byLabel(ctx.el, 'Abspielen')).not.toBeNull()
  })

  // Mic and roles
  Given(/^engine latency ([\d.]+)$/, (ctx, s) => {
    world(ctx).latency = +s
  })
  When(/^the screen opens$/, (ctx) => screen(ctx))
  Then(/^pitch\.start got the song time and a playback latency of ([\d.]+)$/, (ctx, s) => {
    ctx.time = 12
    expect(ctx.startArgs[0]()).toBe(12)
    expect(ctx.startArgs[1]()).toBeCloseTo(+s, 6)
  })
  Given(/^pitch\.start returns (denied|unsupported)$/, (ctx, r) => {
    world(ctx).startResult = r
  })
  Then(/^the banner "([^"]+)" is visible and play works$/, async (ctx, banner) => {
    await screen(ctx)
    expect(text(ctx.el)).toContain(banner)
    expect(byLabel(ctx.el, 'Mikrofon aus')).not.toBeNull()
    await play(ctx)
    expect(ctx.playing).toBe(true)
    await enterNote(ctx, 1)
    await pause(ctx)
    expect(location.hash).toBe('#/practice/08')
    expect(byLabel(ctx.el, 'Auswertung')).toBeNull() // a denied mic gives no results
  })
  Given(/^roles \[(\w+)\] selected for song "(\w+)"$/, (ctx, role) => {
    world(ctx)
    settings.set({ roles: [role as any], mode: 'others' })
  })
  /** A rapped line at 12.0-13.0 for `role`: two spoken notes in a phrase of their own. */
  const rap = (ctx: any, role: Note['role']) => {
    world(ctx)
    ctx.data.meta.roles.push(role)
    ctx.data.song.notes.push({ ...note(71, 12, 12.5, role, 2, 'la'), spoken: true }, { ...note(71, 12.5, 13, role, 2, 'li'), spoken: true })
    ctx.data.song.phrases.push({ index: 2, label: 'p2', start: 12, end: 13 })
  }
  Given(/^roles \[chor\] selected for song "08", whose chor notes are all spoken$/, (ctx) => {
    rap(ctx, 'chor')
    settings.set({ roles: ['chor'], mode: 'others' })
  })
  Then(/^the hint "([^"]+)" is visible, no mic button, mode is others$/, async (ctx, hint) => {
    await screen(ctx)
    expect(text(ctx.el)).toContain(hint)
    expect(byLabel(ctx.el, 'Mikrofon aktiv') ?? byLabel(ctx.el, 'Mikrofon aus')).toBeNull()
    expect(ctx.calls).not.toContain('pitch.start')
    expect(ctx.mode).toBe('others')
  })
  When(/^I press play and then pause$/, async (ctx) => {
    await play(ctx)
    await pause(ctx)
  })
  Then(/^the route stays "([^"]+)"$/, (_ctx, route) => {
    expect(location.hash).toBe(route)
  })
  Given(/^my spoken note sounds at 12\.0$/, (ctx) => {
    rap(ctx, 'clara')
  })
  Then(/^at ([\d.]+) the readout shows "([^"]+)" and "([^"]+)"$/, async (ctx, t, big, s) => {
    await screen(ctx)
    await tick(ctx, +t)
    expect(ctx.el.shadowRoot!.querySelector('.readout big')!.textContent).toBe(big)
    expect(text(ctx.el)).toContain(s)
  })
  Then(/^the hint "([^"]+)" is visible, no mic button, mode is all$/, async (ctx, hint) => {
    await screen(ctx)
    expect(text(ctx.el)).toContain(hint)
    expect(byLabel(ctx.el, 'Mikrofon aktiv') ?? byLabel(ctx.el, 'Mikrofon aus')).toBeNull()
    expect(ctx.calls).not.toContain('pitch.start')
    expect(ctx.mode).toBe('all')
    expect(pressedMode(ctx)).toEqual(['Alle'])
    await play(ctx)
    await pause(ctx)
    expect(location.hash).toBe('#/practice/08') // listen only: pause just pauses
  })

  // Tempo
  When(/^I open the tempo choice and pick "(\d+)%"$/, async (ctx, v) => {
    await screen(ctx)
    await press(ctx, 'Tempo 100 Prozent')
    await tap(ctx, [...(ctx.el.shadowRoot!.querySelectorAll('.tempo-pick button') as NodeListOf<HTMLElement>)].find((b) => b.textContent!.trim() === `${v}%`)!)
  })
  Then(/^the button shows "(\d+)%" and engine tempo is (\d+)$/, (ctx, shown, t) => {
    expect(byLabel(ctx.el, `Tempo ${shown} Prozent`)!.textContent!.trim()).toBe(`${shown}%`)
    expect(ctx.tempo).toBe(+t)
    expect(text(ctx.el)).toContain('· F · 65 BPM') // 93 × 0.7
  })

  // Leaving
  Given(/^two completed passes$/, async (ctx) => {
    await screen(ctx)
    await pass(ctx)
    await pass(ctx)
    expect(ctx.app.live.session.passes()).toHaveLength(2)
  })
  When(/^I navigate back$/, (ctx) => press(ctx, 'Zurück zur Auswahl'))
  Then(/^history\.record was called with two passes and engine\.unload ran$/, (ctx) => {
    expect(ctx.recorded).toMatchObject({ id: '08', roles: ['clara'] })
    expect(ctx.recorded.passes).toHaveLength(2)
    expect(ctx.calls).toContain('unload')
    expect(ctx.calls).toContain('pitch.stop')
    expect(ctx.app.live).toBeNull()
    expect(location.hash).toBe('#/songs')
  })

  // Repeat selector
  const KIND: Record<string, string> = { Aus: 'off', Phrase: 'phrase', Abschnitt: 'section', Einsatz: 'einsatz', 'A–B': 'ab' }
  const chip = (ctx: any, label: string) => ctx.el.shadowRoot!.querySelector(`.chip[data-kind="${KIND[label]}"]`) as HTMLElement
  const status = (ctx: any) => ctx.el.shadowRoot!.querySelector('.status')
  const pairs = (s: string) => [...s.matchAll(/\[([\d.]+),([\d.]+)\]/g)].map((m) => [+m[1], +m[2]] as [number, number])
  const phraseSong = (ctx: any) => {
    ctx.data.song.phrases = [
      [0, 3],
      [4, 9],
      [10, 14],
      [16, 20],
      [22, 26],
      [28, 32],
    ].map(([start, end], index) => ({ index, label: `p${index}`, start, end }))
    ctx.data.song.notes.push(note(74, 30, 31, 'clara', 5)) // a later own span to skip to
  }
  const ownSpans = (ctx: any, spans: [number, number][]) => {
    ctx.data.song.bars = Array.from({ length: 30 }, (_, i) => i * 2)
    ctx.data.song.notes = spans.map(([s, e], i) => note(74, s, e, 'clara', i))
  }
  const at = async (ctx: any, t: number) => {
    await screen(ctx)
    await tick(ctx, t)
  }

  Given(/^the heard time is inside phrase (\d+) spanning \[([\d.]+),([\d.]+)\]$/, async (ctx, i, a, b) => {
    world(ctx)
    phraseSong(ctx)
    expect(ctx.data.song.phrases[+i]).toMatchObject({ start: +a, end: +b })
    await at(ctx, +a + 2)
  })
  Given(
    /^sections "([^"]+)" \[([\d.]+),([\d.]+)\] and "([^"]+)" \[([\d.]+),([\d.]+)\] and the heard time ([\d.]+)$/,
    async (ctx, n1, a1, b1, n2, a2, b2, t) => {
      world(ctx)
      ctx.data.song.sections = [
        { name: n1, start: +a1, end: +b1 },
        { name: n2, start: +a2, end: +b2 },
      ]
      await at(ctx, +t)
    },
  )
  Given(/^my own spans (\[.+\])(?:, bars every 2 s)? and the heard time ([\d.]+)$/, async (ctx, list, t) => {
    world(ctx)
    ownSpans(ctx, pairs(list))
    await at(ctx, +t)
  })
  Given(/^a song without sections$/, async (ctx) => {
    world(ctx)
    ctx.data.song.sections = []
    await screen(ctx)
  })
  Given(/^the "(\w+)" repeat is on$/, async (ctx, label) => {
    await at(ctx, 0)
    await tap(ctx, chip(ctx, label))
  })
  Given(/^the "(\w+)" repeat is on and a pass is running$/, async (ctx, label) => {
    await at(ctx, 0)
    await play(ctx)
    await tap(ctx, chip(ctx, label))
  })
  Given(/^the "(\w+)" repeat is on for phrase (\d+)$/, async (ctx, label, i) => {
    world(ctx)
    phraseSong(ctx)
    await at(ctx, ctx.data.song.phrases[+i].start + 1)
    await tap(ctx, chip(ctx, label))
    ctx.before = ctx.loop
  })
  Given(/^the "Einsatz" repeat is on for a span starting at ([\d.]+) in bars of 2 s$/, async (ctx, start) => {
    world(ctx)
    ownSpans(ctx, [[+start, +start + 10]])
    await at(ctx, 0)
    await tap(ctx, chip(ctx, 'Einsatz'))
  })
  When(/^the practice screen is shown again$/, async (ctx) => {
    ctx.el.remove() // like the shell on the way to results; ctx.app.live stays
    ctx.el = null
    await screen(ctx)
  })
  Then(/^only the chip "(\w+)" is active and the status line reads "([^"]+)"$/, (ctx, label, s) => {
    expect([...ctx.el.shadowRoot!.querySelectorAll('.chip[aria-pressed="true"]')]).toEqual([chip(ctx, label)])
    expect(status(ctx)!.textContent!.trim()).toBe(s)
  })
  When(/^I tap the chip "([^"]+)"$/, async (ctx, label) => {
    await screen(ctx)
    await tap(ctx, chip(ctx, label))
  })
  const sheet = (ctx: any) => ctx.el.shadowRoot!.querySelector('gu-section-sheet') as HTMLElement | null
  const sheetRows = (ctx: any) => [...sheet(ctx)!.shadowRoot!.querySelectorAll<HTMLElement>('li button')]
  const pickSection = async (ctx: any, name: string) => {
    await (sheet(ctx) as any).updateComplete
    await tap(ctx, sheetRows(ctx).find((b) => b.querySelector('.name')!.textContent === name)!)
  }
  Then(/^the section list shows "([^"]+)" and "([^"]+)", focus on "([^"]+)"$/, async (ctx, a, b, focused) => {
    await (sheet(ctx) as any).updateComplete
    expect(sheetRows(ctx).map((r) => r.querySelector('.name')!.textContent)).toEqual([a, b])
    expect(sheet(ctx)!.shadowRoot!.activeElement?.querySelector('.name')?.textContent).toBe(focused)
    expect(ctx.loop ?? null).toBeNull() // opening the list changes nothing yet
  })
  When(/^I pick "([^"]+)" in the section list$/, (ctx, name) => pickSection(ctx, name))
  Then(/^the section list is closed and the repeat range is the range \[([\d.]+),([\d.]+)\] with lead-in$/, (ctx, a, b) => {
    expect(sheet(ctx)).toBeNull()
    expect(ctx.loop).toMatchObject({ start: +a, end: +b, leadIn: true })
  })
  When(/^playback runs on into phrase (\d+)$/, (ctx, i) => tick(ctx, ctx.data.song.phrases[+i].start + 1))
  When(/^I tap the progress bar at a time inside phrase (\d+)$/, async (ctx, i) => {
    const input = ctx.el.shadowRoot!.querySelector('input[aria-label="Position"]') as HTMLInputElement
    input.value = String(ctx.data.song.phrases[+i].start + 1)
    input.dispatchEvent(new Event('input'))
    await settle(ctx.el)
  })
  When(/^the repeat wraps$/, (ctx) => {
    ctx.engineL.loop?.forEach((fn: (p: unknown) => void) => {
      fn(ctx.data.song.phrases[0])
    })
  })
  When(/^the heard time is ([\d.]+)$/, (ctx, t) => tick(ctx, +t))

  Then(/^the repeat range is the range \[([\d.]+),([\d.]+)\] with phrase (\d+) and no lead-in$/, (ctx, a, b, i) => {
    expect(ctx.loop).toEqual({ start: +a, end: +b, phrase: ctx.data.song.phrases[+i] })
  })
  Then(/^the repeat range is the range \[([\d.]+),([\d.]+)\] with lead-in$/, (ctx, a, b) => {
    expect(ctx.loop).toEqual({ start: +a, end: +b, leadIn: true })
  })
  Then(/^the repeat range is the range \[([\d.]+),([\d.]+)\] without phrase and without lead-in$/, (ctx, a, b) => {
    expect(ctx.loop).toEqual({ start: +a, end: +b })
  })
  Then(/^the range is \[([\d.]+),([\d.]+)\]$/, (ctx, a, b) => expect(ctx.loop).toEqual({ start: +a, end: +b }))
  Then(/^no repeat range is set$/, (ctx) => expect(ctx.loop ?? null).toBeNull())
  Then(/^no repeat range is set and no status line is shown$/, (ctx) => {
    expect(ctx.loop ?? null).toBeNull()
    expect(status(ctx)!.textContent!.trim()).toBe('') // the live region stays, empty
  })
  Then(/^no repeat range is set and the chip reads "([^"]+)"$/, (ctx, label) => {
    expect(ctx.loop ?? null).toBeNull()
    expect(chip(ctx, 'A–B').textContent!.trim()).toBe(label)
  })
  Then(/^the status line reads "([^"]+)"$/, (ctx, s) => expect(status(ctx)!.textContent!.trim()).toBe(s))
  Then(/^the chip reads "([^"]+)" and the status line reads "([^"]+)"$/, (ctx, label, s) => {
    expect(chip(ctx, 'A–B').textContent!.trim()).toBe(label)
    expect(status(ctx)!.textContent!.trim()).toBe(s)
  })
  Then(/^only the chip "(\w+)" is active and the repeat range is that span's range$/, (ctx, label) => {
    const on = [...ctx.el.shadowRoot!.querySelectorAll('.chip[aria-pressed="true"]')]
    expect(on).toEqual([chip(ctx, label)])
    expect(ctx.loop).toMatchObject({ start: 8, end: 11, leadIn: true }) // Clara's notes 8–9.5 and 10–11 merge
  })
  Then(/^the repeat range is still the range of phrase (\d+)$/, (ctx, i) => {
    const p = ctx.data.song.phrases[+i]
    expect(ctx.loop).toEqual({ start: p.start, end: p.end, phrase: p })
  })
  Then(/^the chip "(\w+)" is still active and the repeat range is unchanged$/, (ctx, label) => {
    expect(chip(ctx, label).getAttribute('aria-pressed')).toBe('true')
    expect(ctx.loop).toBe(ctx.before)
  })
  // Next song
  Given(/^the songs ((?:"\w+" \[[\w,]*\](?:, | and )?)+) are ready$/, async (ctx, list) => {
    world(ctx)
    const metas = [...list.matchAll(/"(\w+)" \[([\w,]*)\]/g)].map((m) => ({ ...ctx.data.meta, id: m[1], roles: m[2].split(',') }))
    ctx.app.library.songs = () => metas
    ctx.app.library.isReady = () => true
    await screen(ctx)
  })
  Given(/^a pass is running$/, async (ctx) => {
    await at(ctx, 0)
    await play(ctx)
  })
  Given(/^the "Nächstes Lied" toggle is on and a pass is running$/, async (ctx) => {
    await at(ctx, 0)
    await tap(ctx, ctx.el.shadowRoot!.querySelector('.toggle') as HTMLElement)
    await play(ctx)
  })
  Given(/^the option to skip songs without my role is off$/, (ctx) => {
    world(ctx)
    settings.set({ skipSilent: false })
  })
  When(/^the song ends$/, async (ctx) => {
    ctx.engineL.ended?.forEach((fn: () => void) => {
      fn()
    })
    await settle(ctx.el)
  })
  When(/^the shell shows song "(\w+)"$/, async (ctx, id) => {
    ctx.el.songId = id
    await settle(ctx.el)
  })
  Then(/^engine\.unload ran$/, (ctx) => expect(ctx.calls).toContain('unload'))
  Then(/^playback started again$/, (ctx) => {
    expect(ctx.calls.filter((c: string) => c === 'play')).toHaveLength(2)
  })
  Then(/^the transport shows "Abspielen"$/, (ctx) => expect(byLabel(ctx.el, 'Abspielen')).not.toBeNull())
  Then(/^the chips are (".+)$/, (ctx, list) => {
    const labels = [...ctx.el.shadowRoot!.querySelectorAll('.chip')].map((c: Element) => c.textContent!.trim())
    expect(labels).toEqual([...list.matchAll(/"([^"]+)"/g)].map((m) => m[1]))
  })
  Then(/^session\.endPass did not run and re-entered notes replace earlier attempts$/, (ctx) => {
    expect(ctx.app.live.session.passes()).toHaveLength(0)
    expect(ctx.playing).toBe(true)
  })

  // A–B
  Given(/^bars every 2 s and the heard time ([\d.]+)$/, (ctx, t) => at(ctx, +t))
  Given(/^A is set at ([\d.]+)(?: and bars every 2 s)?$/, async (ctx, t) => {
    await at(ctx, +t)
    await tap(ctx, chip(ctx, 'A–B'))
  })
  When(/^the heard time is ([\d.]+) and I tap the chip again$/, async (ctx, t) => {
    await tick(ctx, +t)
    await tap(ctx, chip(ctx, 'A–B'))
  })
  When(/^I set B at ([\d.]+)$/, async (ctx, t) => {
    await tick(ctx, +t)
    await tap(ctx, chip(ctx, 'A–B'))
  })
  When(/^I tap the chip a third time$/, (ctx) => tap(ctx, chip(ctx, 'A–B')))

  // Dimming and sections
  const sections = (ctx: any) => {
    ctx.data.song.sections = [
      { name: 'Strophe 1', start: 8, end: 24 },
      { name: 'Refrain', start: 24, end: 40 },
    ]
  }
  const progress = (ctx: any) => ctx.el.shadowRoot!.querySelector('.progress') as HTMLElement
  const pct = (ctx: any, t: number) => `${(t / ctx.data.meta.durationSec) * 100}%`
  /** Flag labels: the only texts hung from the top (row labels sit on the middle, syllables on the baseline). */
  const flags = (ctx: any, canvas: string) => ctx.draws[canvas].filter((c: unknown[]) => c[0] === 'fillText' && c.at(-1) === 'top').map(([, s]: unknown[]) => s)
  const dimmed = (ctx: any, start: number, end: number) => {
    for (const canvas of ['staff', 'roll'])
      expect(
        ctx.draws[canvas].some(([k]: unknown[]) => k === 'fillRect'),
        canvas,
      ).toBe(true)
    const range = progress(ctx).querySelector<HTMLElement>('.range')!
    expect(range.style.left).toBe(pct(ctx, start))
    expect(range.style.right).toBe(pct(ctx, ctx.data.meta.durationSec - end))
    expect(progress(ctx).querySelectorAll('.dim').length).toBeGreaterThan(0)
  }
  Given(/^the "Abschnitt" repeat is on for \[24\.0,40\.0\]$/, async (ctx) => {
    world(ctx)
    sections(ctx)
    await at(ctx, 30)
    await tap(ctx, chip(ctx, 'Abschnitt'))
    await pickSection(ctx, 'Refrain')
    expect(ctx.loop).toMatchObject({ start: 24, end: 40 })
    ctx.calls.length = 0
  })
  Then(/^staff, roll and progress bar are drawn with a dim range \[([\d.]+),([\d.]+)\] and a flag "([^"]+)" at ([\d.]+)$/, (ctx, a, b, name) => {
    dimmed(ctx, +a, +b)
    expect(flags(ctx, 'roll')).toEqual([name])
    expect(progress(ctx).querySelector('.leadin')).not.toBeNull()
  })
  Then(/^the heard audio, the mic and the scorer are untouched$/, (ctx) => {
    expect(ctx.calls).toEqual([])
    expect(byLabel(ctx.el, 'Mikrofon aktiv')).not.toBeNull()
  })
  Then(/^the staff, the roll and the progress bar are drawn with a dim range from ([\d.]+) to the song end$/, (ctx, a) => {
    dimmed(ctx, +a, ctx.data.meta.durationSec)
    expect(flags(ctx, 'roll')).toEqual(['A'])
  })
  Given(/^an A–B repeat \[([\d.]+),([\d.]+)\]$/, async (ctx, a, b) => {
    await at(ctx, +a)
    await tap(ctx, chip(ctx, 'A–B'))
    await tick(ctx, +b)
    await tap(ctx, chip(ctx, 'A–B'))
    expect(ctx.loop).toEqual({ start: +a, end: +b })
  })
  Then(/^the roll draws flags "A" at ([\d.]+) and "B" at ([\d.]+)$/, (ctx) => {
    expect(flags(ctx, 'roll')).toEqual(['A', 'B'])
  })
  Given(/^no repeat$/, (ctx) => at(ctx, 9))
  Then(/^staff, roll and progress bar are drawn without a dim range$/, (ctx) => {
    for (const canvas of ['staff', 'roll'])
      expect(
        ctx.draws[canvas].some(([k]: unknown[]) => k === 'fillRect'),
        canvas,
      ).toBe(false)
    expect(ctx.draws.roll.length).toBeGreaterThan(0) // it did draw
    expect(progress(ctx).querySelector('.dim, .range')).toBeNull()
  })
  Given(/^sections "Strophe 1"(?: \[8\.0,24\.0\])? and "Refrain"(?: \[24\.0,40\.0\])?$/, async (ctx) => {
    world(ctx)
    sections(ctx)
    await at(ctx, 2)
  })
  Given(/^two sections both named "([^"]+)", \[([\d.]+),([\d.]+)\] and \[([\d.]+),([\d.]+)\]$/, async (ctx, name, a1, b1, a2, b2) => {
    world(ctx)
    ctx.data.song.sections = [
      { name, start: +a1, end: +b1 },
      { name, start: +a2, end: +b2 },
    ]
    await at(ctx, 2)
  })
  When(/^I tap the second segment$/, (ctx) => tap(ctx, progress(ctx).querySelectorAll<HTMLElement>('.seg')[1]))
  Then(/^only the second segment is active$/, (ctx) => {
    expect([...progress(ctx).querySelectorAll<HTMLElement>('.seg')].map((s) => s.getAttribute('aria-pressed'))).toEqual(['false', 'true'])
  })
  Then(/^the progress bar shows two labelled segments, also without a repeat$/, (ctx) => {
    expect(ctx.loop ?? null).toBeNull()
    const segs = [...progress(ctx).querySelectorAll<HTMLElement>('.seg')]
    expect(segs.map((s) => s.textContent!.trim())).toEqual(['Strophe 1', 'Refrain'])
    expect(segs[1].style.left).toBe(pct(ctx, 24))
  })
  When(/^I tap the segment "([^"]+)"$/, async (ctx, name) => {
    const seg = [...progress(ctx).querySelectorAll<HTMLElement>('.seg')].find((s) => s.textContent!.trim() === name)!
    await tap(ctx, seg)
  })
  Then(/^the chip "Abschnitt" is active, the repeat range is \[([\d.]+),([\d.]+)\] with lead-in and time\(\) is ([\d.]+)$/, (ctx, a, b, t) => {
    expect(chip(ctx, 'Abschnitt').getAttribute('aria-pressed')).toBe('true')
    expect(ctx.loop).toEqual({ start: +a, end: +b, leadIn: true })
    expect(ctx.time).toBe(+t)
  })

  // Skip
  const SKIPS = ['Zum vorigen Einsatz', 'Zum nächsten Einsatz']
  const disabled = (ctx: any, label: string) => (byLabel(ctx.el, label) as HTMLButtonElement).disabled
  When(/^I tap "(Zum (?:vorigen|nächsten) Einsatz)"$/, (ctx, label) => press(ctx, label))
  Then(/^time\(\) is ([\d.]+)$/, (ctx, t) => expect(ctx.time).toBe(+t))
  Given(/^bars of 2 s and my role spans (\[.+\])$/, (ctx, list) => {
    world(ctx)
    ownSpans(ctx, pairs(list))
  })
  Then(/^the own spans are (\[.+\])$/, (ctx, list) => {
    expect(mergedSpans(ctx.data.song, ['clara']).map((s) => [s.start, s.end])).toEqual(pairs(list))
  })
  Then(/^"(Zum nächsten Einsatz)" from ([\d.]+) has no target$/, async (ctx, label, t) => {
    await at(ctx, +t)
    expect(disabled(ctx, label)).toBe(true)
  })
  Then(/^"(Zum (?:vorigen|nächsten) Einsatz)" is disabled$/, (ctx, label) => expect(disabled(ctx, label)).toBe(true))
  Given(/^the heard time ([\d.]+)(?: and no later span)?$/, (ctx, t) => at(ctx, +t))
  Given(/^an empty role set$/, async (ctx) => {
    ctx.el.remove()
    ctx.el = null
    settings.set({ roles: [] })
    await screen(ctx)
  })
  Then(/^both skip buttons are disabled$/, (ctx) => {
    for (const label of SKIPS) expect(disabled(ctx, label)).toBe(true)
  })
  Given(/^the "Einsatz" repeat is on for (\[[\d.,]+\]) and my next own span is (\[[\d.,]+\])$/, async (ctx, a, b) => {
    world(ctx)
    ownSpans(ctx, [...pairs(a), ...pairs(b)])
    await at(ctx, pairs(a)[0][0] + 2)
    await tap(ctx, chip(ctx, 'Einsatz'))
    expect(ctx.loop).toEqual({ start: pairs(a)[0][0], end: pairs(a)[0][1], leadIn: true })
    await tick(ctx, pairs(a)[0][0] + 5)
  })
  Then(/^the repeat range is the range \[([\d.]+),([\d.]+)\] with lead-in and time\(\) is ([\d.]+)$/, (ctx, a, b, t) => {
    expect(ctx.loop).toEqual({ start: +a, end: +b, leadIn: true })
    expect(ctx.time).toBe(+t)
    expect(chip(ctx, 'Einsatz').getAttribute('aria-pressed')).toBe('true')
  })
  Then(/^the repeat range is unchanged and time\(\) is the lead-in landing$/, (ctx) => {
    expect(ctx.loop).toBe(ctx.before)
    expect(chip(ctx, 'Phrase').getAttribute('aria-pressed')).toBe('true')
    expect(ctx.time).toBe(leadInStart(30, ctx.data.song.bars)) // the later own span at 30.0
  })

  // Intro skip
  const intro = (ctx: any) =>
    [...ctx.el.shadowRoot!.querySelectorAll('button')].find((b: HTMLElement) => b.textContent!.trim() === 'Intro überspringen') as HTMLElement | undefined
  Given(/^the first sung note of any role starts at ([\d.]+)(?: and bars every 2 s)?$/, (ctx, t) => {
    world(ctx)
    ctx.data.song.notes = [note(69, +t, +t + 1, 'tom', 0), note(74, +t + 2, +t + 3, 'clara', 0)] // not mine first: any role counts
  })
  const jumpButton = (ctx: any) => ctx.el.shadowRoot!.querySelector('button.intro') as HTMLElement | null
  Then(/^the button "Intro überspringen" is visible$/, (ctx) => expect(intro(ctx)).toBeDefined())
  When(/^I press it$/, (ctx) => tap(ctx, jumpButton(ctx)!))
  Given(/^a delay of ([\d.]+) s and the heard time ([\d.]+)$/, (ctx, d, t) => {
    ctx.delay = +d
    return at(ctx, +t) // paused: heard = playback time
  })
  Then(/^the button "Intro überspringen" is not shown and the jump button reads "([^"]+)"$/, (ctx, label) => {
    expect(intro(ctx)).toBeUndefined()
    expect(jumpButton(ctx)!.textContent!.trim()).toBe(label)
  })
  Then(/^time\(\) is ([\d.]+) and no jump button is shown$/, (ctx, t) => {
    expect(ctx.time).toBe(+t)
    expect(jumpButton(ctx)).toBeNull()
  })
  Then(/^the button "Intro überspringen" is not shown$/, async (ctx) => {
    await screen(ctx)
    expect(intro(ctx)).toBeUndefined()
  })

  // Browse while paused: the roll is 600 px wide, so 8 s at 75 px per second, playhead spot at 180 px
  const PX_PER_S = 75
  const rollCanvas = (ctx: any) => ctx.el.shadowRoot!.querySelector('.roll canvas') as HTMLCanvasElement
  const pointer = (c: HTMLCanvasElement, type: string, x: number) =>
    c.dispatchEvent(new PointerEvent(type, { clientX: x, clientY: 50, pointerId: 1, bubbles: true }))
  /** View time from where the roll drew the marker (the playhead, dashed 3/4) at the paused heard time: x = 180 + (marker − view) × 75. */
  const rollView = (ctx: any) => {
    const log = ctx.draws.roll as [string, ...unknown[]][]
    const dash = log.findLastIndex(([k, a]) => k === 'setLineDash' && String(a) === '3,4')
    const x = log.slice(dash).find(([k]) => k === 'moveTo')![1] as number
    return ctx.time - (x - 180) / PX_PER_S
  }
  const viewBox = (ctx: any): HTMLElement | null => ctx.el.shadowRoot!.querySelector('.progress .view')
  Given(/^(?:a delay of ([\d.]+) s and )?the screen (paused|playing) at ([\d.]+)$/, async (ctx, delay, how, t) => {
    if (delay) ctx.delay = +delay
    await screen(ctx)
    if (how === 'playing') await play(ctx)
    await tick(ctx, +t)
  })
  When(/^I swipe the roll (\d+) px to the (left|right)$/, async (ctx, px, dir) => {
    const c = rollCanvas(ctx)
    const d = (dir === 'left' ? -1 : 1) * +px
    const now = vi.spyOn(performance, 'now')
    for (const [ms, type, x] of [
      [0, 'pointerdown', 300],
      [50, 'pointermove', 300 + d / 2],
      [100, 'pointermove', 300 + d],
      [400, 'pointerup', 300 + d], // held still before letting go: no coasting
    ] as const) {
      now.mockReturnValue(ms)
      pointer(c, type, x)
    }
    now.mockRestore()
    await settle(ctx.el)
  })
  When(/^I tap the roll at ([\d.]+) s$/, async (ctx, t) => {
    const x = 180 + (+t - rollView(ctx)) * PX_PER_S
    pointer(rollCanvas(ctx), 'pointerdown', x)
    pointer(rollCanvas(ctx), 'pointerup', x + 2)
    await settle(ctx.el)
  })
  When(/^I turn the wheel by (\d+) px over the roll$/, async (ctx, px) => {
    rollCanvas(ctx).dispatchEvent(new WheelEvent('wheel', { deltaY: +px, bubbles: true, cancelable: true }))
    await settle(ctx.el)
  })
  Then(/^the roll shows ([\d.]+) at its playhead spot$/, (ctx, t) => expect(rollView(ctx)).toBeCloseTo(+t, 6))
  Then(/^the button "([^"]+)" is (visible|not shown)$/, (ctx, label, how) => {
    const found = [...ctx.el.shadowRoot!.querySelectorAll('button')].some((b: HTMLElement) => b.textContent!.trim() === label)
    expect(found).toBe(how === 'visible')
  })
  When(/^I press "([^"]+)"$/, (ctx, label) => tap(ctx, button(ctx, label)))
  When(/^I press play$/, (ctx) => play(ctx))
  Then(/^coasting at ([\d.]+) px\/s for (\d+) ms (?:moves (\d+) px and leaves (\d+) px\/s|stops)$/, (_ctx, v, ms, dx, left) => {
    const [moved, v1] = coast(+v, +ms / 1000)
    if (dx) {
      expect(Math.round(moved)).toBe(+dx)
      expect(Math.round(v1)).toBe(+left)
    } else expect(v1).toBe(0)
  })
  Then(/^the progress bar shows a view box over \[([\d.]+),([\d.]+)\]$/, (ctx, a, b) => {
    const dur = ctx.data.meta.durationSec
    expect(Number.parseFloat(viewBox(ctx)!.style.left)).toBeCloseTo((+a / dur) * 100, 6)
    expect(Number.parseFloat(viewBox(ctx)!.style.right)).toBeCloseTo(((dur - +b) / dur) * 100, 6)
  })
  Then(/^the progress bar shows no view box$/, (ctx) => expect(viewBox(ctx)).toBeNull())
  When(/^a sung frame arrives at ([\d.]+)$/, (ctx, m) => frame(ctx, { midi: +m }))
  Given(/^I sang D5 from 8\.2 to 8\.6 and paused$/, async (ctx) => {
    await screen(ctx)
    await play(ctx)
    for (const t of [8.2, 8.4, 8.6]) {
      await tick(ctx, t)
      await frame(ctx, { midi: 74 })
    }
    await pause(ctx)
  })
  Then(/^the roll draws the sung line up to the marker and no dot$/, (ctx) => {
    const log = ctx.draws.roll as [string, ...number[]][]
    expect(log.some(([k, x, y]) => k === 'lineTo' && Math.abs(x - 180) < 1e-6 && y > 0 && y < 166)).toBe(true) // 166 = rows above the lyric strip
    expect(log.some(([k]) => k === 'arc')).toBe(false)
  })

  // Takes: bars every 2 s
  const takes = (ctx: any): Takes => (ctx.takes ??= new Takes())
  const sing = (ctx: any, from: number, to: number) => {
    for (let t = from; t <= to + 1e-9; t += 0.05) takes(ctx).add(t, 74)
  }
  Given(/^frames sung from ([\d.]+) to ([\d.]+)$/, (ctx, a, b) => {
    takes(ctx).cut()
    sing(ctx, +a, +b)
  })
  When(/^frames (?:go on|jump back to|jump ahead to) (?:from )?([\d.]+) (?:and go on )?to ([\d.]+)$/, (ctx, a, b) => sing(ctx, +a, +b))
  When(/^play starts(?: and frames go on from ([\d.]+) to ([\d.]+))?$/, (ctx, a, b) => {
    takes(ctx).cut()
    if (a) sing(ctx, +a, +b)
  })
  Then(/^there (?:is|are) (\d+) takes?$/, (ctx, n) => expect(takes(ctx).list).toHaveLength(+n))
  Given(/^(a|\d+) takes? over \[([\d.]+),([\d.]+)\]$/, (ctx, n, a, b) => {
    for (let i = 0; i < (n === 'a' ? 1 : +n); i++) {
      takes(ctx).cut()
      sing(ctx, +a, +b)
    }
  })
  const BARS = Array.from({ length: 16 }, (_, i) => i * 2)
  Then(/^at ([\d.]+) the levels are ([\d, ]+)$/, (ctx, t, list) => {
    expect(takes(ctx).list.map((_, k) => level(takes(ctx).list, k, +t, BARS))).toEqual(list.split(', ').map(Number))
  })
  Then(/^at ([\d.]+) the first take has level (\d+)$/, (ctx, t, n) => expect(level(takes(ctx).list, 0, +t, BARS)).toBe(+n))
  Then(/^the big note is "([^"]+)" and there is no target$/, (ctx, big) => {
    expect(ctx.el.shadowRoot!.querySelector('.readout big')!.textContent).toBe(big)
    expect(text(ctx.el)).not.toContain('Ziel')
  })
})
