import { css, html, LitElement, svg } from 'lit'
import { LEAD_IN_SEC, leadInStart, type Mode, type Range, type Tempo } from '../../core/audio-engine'
import type { Phrase, RoleId, Section, Song, Span } from '../../core/content'
import { heldDeviation, liveDeviation, noteName } from '../../core/scorer'
import { Session } from '../../core/session'
import type { LoadedSong, PitchFrame } from '../../core/types'
import { type AppContext, getContext } from '../context'
import type { DrawState, Marks } from '../draw/canvas'
import { draw as drawRoll, octaveVote, ROLL_SPOT, rollTimeAt, rollWindow } from '../draw/roll'
import { barsPerPage, draw as drawStaff, pageOf, staffSpot, staffTimeAt } from '../draw/staff'
import { announceScreen } from '../focus'
import { icon, shapes } from '../icons'
import { abRange, clock, einsatzRange, leadInRange, ownSpans, phraseRange, type RepeatKind, sectionAt, snapToBar, trimSection } from '../repeat'
import '../section-sheet'
import { Takes } from '../takes'
import { wake } from '../wake-lock'

const MODES: [Mode, string][] = [
  ['all', 'Alle'],
  ['others', 'Für andere'],
  ['backing', 'Playback'],
]
const TEMPOS: Tempo[] = [100, 90, 80, 70]
/** Browsers before the Popover API (iOS 16) cycle the tempo on the button instead. */
const POPOVER = typeof HTMLElement !== 'undefined' && 'showPopover' in HTMLElement.prototype
const CHIPS: [RepeatKind, string][] = [
  ['off', 'Aus'],
  ['phrase', 'Phrase'],
  ['section', 'Abschnitt'],
  ['einsatz', 'Einsatz'],
  ['ab', 'A–B'],
]

// Icons from the artboards
const BACK = icon(shapes.back, 20)
const GEAR = icon(shapes.sliders, 20)
const CHART = icon(svg`<path d="M5 20V12M12 20V5M19 20v-5" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"/>`, 20)
const TO_START = icon(shapes.toStart)
const SKIP_PREV = icon(svg`<g fill="currentColor"><path d="M18 5v14l-9-7z"/><rect x="6" y="5" width="2.5" height="14" rx="1"/></g>`, 20)
const SKIP_NEXT = icon(svg`<g fill="currentColor"><path d="M6 5v14l9-7z"/><rect x="15.5" y="5" width="2.5" height="14" rx="1"/></g>`, 20)
const PAUSE = icon(shapes.pause, 28)
const PLAY = icon(shapes.play, 28)
const MIC = icon(shapes.mic, 18)
const MIC_OFF = icon(
  svg`<g fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="9" y="3" width="6" height="12" rx="3"/><path d="M5 11a7 7 0 0014 0M12 18v3M4 4l16 16"/></g>`,
  18,
)

/** Ends the live session: unload, mic off, history. Back button and the shell (routes outside practice and results) call it; no-op without one. */
export function leaveSession(ctx: AppContext): void {
  const live = ctx.live
  if (!live) return
  ctx.live = null
  const running = live.session.endPass() // a pass still running counts
  ctx.engine.unload()
  ctx.pitch.stop()
  const roles = ctx.settings.get().roles
  if (running) ctx.history.recordPass(live.songId, roles, running).catch(console.error)
  ctx.history.record(live.songId, roles, live.session.passes()).catch(console.error)
}

/**
 * Until my next entry, while none of my notes sounds at heard time `t`: `Einsatz in {n} Takten · {s} s` (bar lines
 * before it; seconds at the tempo, rounded up), `Einsatz in {s} s` within the bar, '' under 1 s or when nothing comes.
 */
export function entryCountdown(song: Song, roles: RoleId[], t: number, tempo: number): string {
  const mine = song.notes.filter((n) => roles.includes(n.role))
  if (mine.some((n) => n.start <= t && t < n.end)) return ''
  const next = mine.find((n) => n.start > t)
  if (!next || next.start - t < 1) return ''
  const bars = song.bars.filter((b) => b > t && b <= next.start).length
  const secs = Math.ceil(((next.start - t) * 100) / tempo)
  return `Einsatz in ${bars ? `${bars} ${bars === 1 ? 'Takt' : 'Takten'} · ` : ''}${secs} s`
}

/** Under this many px of sideways movement a pointer down and up is a tap, else a swipe. */
const TAP_PX = 8
/** A tap on the roll or staff snaps to a note onset at most this far away. */
const SNAP_SEC = 1
/** Coasting after a swipe: speed decays with this time constant, s, and stops under COAST_STOP px/s. */
const COAST_TAU = 0.325
const COAST_STOP = 10
/** The finger's speed at release is measured over this last stretch, ms. */
const FLICK_MS = 100

/** One step of coasting at `v` px/s for `dt` s: [px moved, speed left]; the speed drops to 0 under COAST_STOP. */
export function coast(v: number, dt: number): [number, number] {
  const k = Math.exp(-dt / COAST_TAU)
  const left = v * k
  return [v * COAST_TAU * (1 - k), Math.abs(left) < COAST_STOP ? 0 : left]
}

/** The mounted screen. AudioEngine has no `off`, so both engines are wired once and forward here. */
let current: GuPractice | null = null
const wired = new WeakSet<object>()

/** Live practice screen. The shell sets `songId`. */
export class GuPractice extends LitElement {
  static properties = {
    songId: {},
    loaded: { state: true },
    t: { state: true },
    mode: { state: true },
    playing: { state: true },
    mic: { state: true },
    tempo: { state: true },
    repeat: { state: true },
    kind: { state: true },
    pointA: { state: true },
    view: { state: true },
    sectionsOpen: { state: true },
  }
  static styles = css`
    :host { display: grid; gap: 12px; box-sizing: border-box; min-height: 100vh; padding: 28px 20px 24px; max-width: 560px; margin: 0 auto;
      grid-template-areas: 'head' 'note' 'mode' 'staff' 'roll' 'readout' 'transport'; grid-template-columns: minmax(0, 1fr); grid-template-rows: auto auto auto auto auto auto 1fr; }
    @media (min-width: 960px) {
      :host { max-width: 1280px; padding: 24px 40px 32px; column-gap: 24px; row-gap: 16px; grid-template-columns: minmax(0, 1fr) 360px;
        grid-template-areas: 'head head' 'note note' 'staff mode' 'staff readout' 'roll transport' 'roll .'; grid-template-rows: auto auto auto auto auto 1fr; }
      h1 { font-size: 26px !important; }
      .card { border-radius: 24px !important; }
    }
    button { font: inherit; color: var(--text); border: 0; cursor: pointer; background: var(--surface); }
    button:disabled { cursor: default; opacity: 0.6; }
    .round { width: 52px; height: 52px; border-radius: 26px; display: flex; align-items: center; justify-content: center; flex: none; background: var(--surface); color: var(--text); }
    header { grid-area: head; display: flex; align-items: center; gap: 12px; }
    header .round { width: 44px; height: 44px; }
    header div { flex: 1; min-width: 0; text-align: center; }
    h1 { font-family: var(--font-display); font-size: 19px; font-weight: 600; margin: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    header p { font-size: 12px; color: var(--muted); margin: 2px 0 0; }
    .note { grid-area: note; margin: 0; padding: 12px 16px; border-radius: 14px; background: var(--ink); color: var(--text); font-size: 14px; }
    .note button { background: none; color: var(--accent); font-weight: 700; text-decoration: underline; padding: 0; } /* inline in the sentence, like a link */
    .mode { grid-area: mode; height: 44px; box-sizing: border-box; border-radius: 14px; background: var(--surface); display: flex; gap: 2px; padding: 4px; font-size: 13px; }
    .mode span { align-self: center; padding: 0 10px 0 8px; color: var(--muted); }
    .mode button { flex: 1 1 auto; border-radius: 10px; background: transparent; padding: 0 6px; white-space: nowrap; }
    .mode button[aria-pressed='true'] { background: var(--accent); color: var(--ink); font-weight: 700; }
    .tempo-pick { display: none; position: fixed; inset: auto; margin: 0; width: 248px; overflow: visible; box-sizing: border-box; padding: 4px; gap: 4px; border: 0; border-radius: 16px; background: var(--ink); box-shadow: 0 8px 24px rgba(8, 30, 60, 0.5); }
    .tempo-pick:popover-open { display: flex; }
    .tempo-pick button { flex: 1; min-width: 0; padding: 0; height: 52px; border-radius: 12px; font-weight: 700; }
    .tempo-pick button[aria-pressed='true'] { background: var(--accent); color: var(--ink); }
    gu-section-sheet { position: absolute; } /* a modal: no cell in the grid */
    .card { background: var(--surface); border-radius: 20px; padding: 12px 10px 8px; }
    .staff { grid-area: staff; display: flex; flex-direction: column; gap: 6px; }
    .legend { display: flex; justify-content: space-between; gap: 12px; font-size: 12px; color: var(--muted); padding: 0 4px; }
    .legend span { display: flex; align-items: center; gap: 6px; }
    .legend i { width: 10px; height: 10px; border-radius: 5px; background: var(--accent); }
    .legend i.other { background: var(--other); }
    canvas { display: block; width: 100%; touch-action: pan-y pinch-zoom; } /* sideways swipes browse the song (paused); pinch zoom stays */
    .staff canvas { height: 112px; }
    .roll { grid-area: roll; }
    .roll canvas { height: 188px; } /* rows plus the lyric strip at the bottom */
    @media (min-width: 960px) { .staff canvas { height: 136px; } .roll canvas { height: 236px; } }
    .readout { grid-area: readout; padding: 12px 16px; display: flex; flex-direction: column; gap: 8px; }
    .readout .line { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; }
    .readout big { font-family: var(--font-display); font-size: 28px; font-weight: 600; line-height: 1; margin-right: 8px; }
    .readout small { font-size: 13px; color: var(--muted); }
    .readout strong { font-size: 14px; }
    /* passive display: thin, labelled ends, no thumb at rest (must not read as a slider) */
    .meter { position: relative; height: 3px; margin-top: 4px; background: var(--line); }
    .meter .band { position: absolute; top: 0; bottom: 0; background: var(--accent); opacity: 0.5; }
    .meter .tick { position: absolute; left: 50%; top: -2px; width: 1px; height: 7px; background: var(--muted); }
    .meter .dot { position: absolute; top: -3px; width: 9px; height: 9px; margin-left: -4.5px; border-radius: 50%; background: var(--text); opacity: 0.4; }
    .meter .mark { position: absolute; top: -7px; width: 3px; height: 17px; margin-left: -1.5px; border-radius: 1.5px; background: var(--text); }
    .ends { display: flex; justify-content: space-between; font-size: 11px; color: var(--muted); margin-top: -4px; }
    .transport { grid-area: transport; align-self: end; display: flex; flex-direction: column; gap: 10px; }
    @media (min-width: 960px) { .transport { align-self: start; background: var(--surface); border-radius: 24px; padding: 20px 24px; } .transport .round { background: var(--bg); } }
    .repeat { display: flex; flex-direction: column; gap: 6px; }
    .repeat .line { display: flex; align-items: center; gap: 8px; min-height: 32px; }
    .repeat .label { flex: none; font-size: 12px; color: var(--muted); }
    .chips { display: flex; flex-wrap: wrap; gap: 6px; }
    .chip, .toggle { height: 40px; padding: 0 14px; border-radius: 20px; font-size: 14px; }
    .chip[aria-pressed='true'], .toggle[aria-pressed='true'] { background: var(--accent); color: var(--ink); }
    .toggle { margin-left: auto; }
    .status { flex: 1; min-width: 0; margin: 0; font-size: 13px; color: var(--muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .intro { flex: none; margin-left: auto; height: 32px; padding: 0 12px; border-radius: 16px; font-size: 13px; }
    .progress { display: flex; align-items: center; gap: 10px; font-size: 12px; color: var(--muted); }
    .progress .track { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
    .progress .segs { position: relative; height: 24px; }
    .progress .seg { position: absolute; top: 0; bottom: 0; padding: 0 4px; margin: 0 1px; border-radius: 6px; font-size: 11px; color: var(--muted);
      overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
    .progress .seg[aria-pressed='true'] { color: var(--accent); }
    .progress .bar { position: relative; }
    .progress .bar div { position: absolute; top: 4px; bottom: 4px; pointer-events: none; }
    .progress .dim { background: var(--bg); opacity: 0.6; z-index: 1; }
    .progress .range { border: 2px solid var(--accent); border-radius: 6px; }
    .progress .leadin { background: var(--accent); opacity: 0.25; border-radius: 6px 0 0 6px; }
    .progress .view { background: var(--text); opacity: 0.18; border-radius: 4px; }
    .progress input { display: block; width: 100%; margin: 0; height: 24px; accent-color: var(--text); }
    .buttons { display: flex; align-items: center; justify-content: space-between; }
    .buttons button.round { font-size: 13px; font-weight: 700; }
    .round[aria-pressed='true'] { background: var(--accent); color: var(--ink); }
    .main { width: 72px; height: 72px; border-radius: 36px; background: var(--accent) !important; color: var(--ink) !important; }
    .mic { display: flex; align-items: center; flex: none; }
    .mic.on { color: var(--accent); }
    .mic:not(.on) { color: var(--muted); }
    /* phone upright: everything on one screen (dvh = the visible height), the roll takes what the other rows leave */
    @media (max-width: 959px) and (orientation: portrait) {
      :host { min-height: 100dvh; padding: 12px 16px 16px; gap: 8px; grid-template-rows: auto auto auto auto minmax(96px, 1fr) auto auto; }
      .mode { height: 40px; }
      .roll { position: relative; }
      .roll canvas { position: absolute; inset: 12px 10px 8px; width: calc(100% - 20px); height: calc(100% - 20px); } /* not in the row's size */
      .transport { gap: 8px; }
      .chips { flex-wrap: nowrap; overflow-x: auto; scrollbar-width: none; }
      .chip, .toggle { flex: none; height: 32px; padding: 0 12px; font-size: 13px; }
      .round { width: 46px; height: 46px; }
      .main { width: 60px; height: 60px; }
    }
    /* small phone (360x740): a shorter staff, so sections plus the hint still fit */
    @media (max-width: 959px) and (orientation: portrait) and (max-height: 760px) { .staff canvas { height: 94px; } }
    /* phone turned sideways: staff and roll on the left, the controls beside them, all on one screen (the roll takes what the rows leave) */
    @media (orientation: landscape) and (max-height: 560px) {
      :host { max-width: none; min-height: 100dvh; padding: 6px 16px; gap: 6px; column-gap: 12px; grid-template-columns: minmax(0, 1fr) 320px;
        grid-template-areas: 'head mode' 'note note' 'staff readout' 'roll transport'; grid-template-rows: auto auto auto minmax(96px, 1fr); }
      header .round { width: 36px; height: 36px; }
      .note { padding: 4px 16px; font-size: 13px; }
      .mode { height: 36px; }
      .card { padding: 8px 10px 6px; }
      .staff canvas { height: 80px; }
      .roll { position: relative; }
      .roll canvas { position: absolute; inset: 8px 10px 6px; width: calc(100% - 20px); height: calc(100% - 14px); } /* not in the row's size */
      .readout { padding: 8px 12px; gap: 4px; justify-content: center; }
      .transport { gap: 6px; }
      .repeat .line { min-height: 24px; }
      .intro { height: 24px; }
      .chips { flex-wrap: nowrap; overflow-x: auto; scrollbar-width: none; }
      .chip, .toggle { flex: none; height: 32px; padding: 0 10px; font-size: 13px; }
      .round { width: 40px; height: 40px; }
      .main { width: 52px; height: 52px; }
    }
  `

  declare songId: string
  declare loaded: LoadedSong | null
  /** Song time of the playhead (engine ticks, seeks). */
  declare t: number
  declare mode: Mode
  declare playing: boolean
  /** pitch.start said ok; false = denied or unsupported, or no part. */
  declare mic: boolean
  declare tempo: Tempo
  declare repeat: Range | null
  /** Active repeat kind; A–B with A set and no repeat range waits for B. */
  declare kind: RepeatKind
  /** A–B point A, a bar line. */
  declare pointA: number | null
  /** Paused browsing: the heard time staff and roll show at their playhead spot; null = they follow the heard time. */
  declare view: number | null
  /** The section list of the Abschnitt chip is open. */
  declare sectionsOpen: boolean
  /** Voiced and unvoiced frames while paused, stamped by wall clock `s` (song time stands still): the readout's only input then. */
  private held: { s: number; midi: number | null }[] = []
  /** The pointer down on a canvas: start x, last x, whether it moved past TAP_PX, recent [ms, x] for the release speed. */
  private drag: { c: HTMLCanvasElement; x0: number; last: number; moved: boolean; tap: boolean; recent: [number, number][] } | null = null
  /** Bumped to end a running coast. */
  private coastRun = 0
  private coasting = false
  /** The section of the Abschnitt repeat. */
  private section: Section | null = null
  /** Where play or the last seek started; heard() holds here during the delay, unless a repeat wrapped back before it. */
  private from = 0
  /** The role set has notes to score in this song; otherwise listen only or rap (`rapsHere`); hints in specs/screen-practice.spec.md. */
  singsHere = false
  /** The role set only raps here: spoken notes, shown and muted like singing, never scored (rap hint). */
  rapsHere = false
  session!: Session
  /** Pitch frames of the last 2 s while playing (readout, the roll's dot), oldest first. */
  frames: PitchFrame[] = []
  /** What was sung in this session with the song, run by run; the roll draws them. */
  private takes = new Takes()
  /** Octave shift (semitones) -> frames voting for it, this song; the roll draws the sung line in the winner (the voice stays in its octave). */
  private octaves = new Map<number, number>()
  /** [first bar, count] of the bars the scrolling staff last showed; null before the first draw. */
  private page: [number, number] | null = null
  /** Redraws the canvases when the layout changes size; happy-dom may not have it. */
  private resize = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => this.requestUpdate())

  constructor() {
    super()
    this.songId = ''
    this.loaded = null
    this.t = 0
    this.mode = 'all'
    this.playing = false
    this.mic = false
    this.tempo = 100
    this.repeat = null
    this.kind = 'off'
    this.pointA = null
    this.view = null
    this.sectionsOpen = false
  }

  connectedCallback() {
    super.connectedCallback()
    current = this
    this.resize?.observe(this)
  }

  disconnectedCallback() {
    super.disconnectedCallback()
    this.resize?.disconnect()
    this.stopCoast()
    wake.set(false)
    if (current === this) current = null
    const live = getContext().live
    if (live?.songId === this.songId) live.repeat = { kind: this.kind, section: this.section, pointA: this.pointA }
    if (this.mic) getContext().pitch.stop()
  }

  updated(changed: Map<string, unknown>) {
    if (changed.has('songId') && this.songId) this.enter().catch(console.error)
    if (!this.loaded) return
    if (changed.has('loaded') && !changed.get('loaded')) announceScreen(this.renderRoot)
    const { settings, library } = getContext()
    const s = settings.get()
    const names = Object.fromEntries(library.roles().map((r) => [r.id, r.name]))
    const state: DrawState = {
      song: this.loaded.song,
      roles: s.roles,
      names,
      t: this.heard(),
      view: this.view ?? undefined,
      frames: this.playing ? this.frames : [], // the dot only while playing
      takes: this.takes.list,
      octave: [...this.octaves].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null,
      tolerance: s.tolerance,
      repeat: this.marks(),
      scroll: true,
    }
    const ctx2d = (sel: string) => this.renderRoot.querySelector<HTMLCanvasElement>(sel)?.getContext('2d') ?? null
    const page = drawStaff(ctx2d('.staff canvas'), state)
    if (page && String(page) !== String(this.page)) {
      this.page = page // the header shows the bars the staff drew
      this.requestUpdate()
    }
    drawRoll(ctx2d('.roll canvas'), state)
  }

  private async enter() {
    const ctx = getContext()
    const { library, engine, pitch, settings } = ctx
    const s = settings.get()
    const auto = ctx.autoplay // taken first: a failing load must not leave it for the next screen
    ctx.autoplay = false
    this.mic = false
    this.view = null
    this.frames = []
    // Back from results: same session, engine still loaded (results may have set repeat/tempo/seek).
    const back = ctx.live?.songId === this.songId ? ctx.live : null
    const loaded = back?.song ?? (await library.getSong(this.songId))
    if (!back) await engine.load(loaded, s.roles)
    this.session = back?.session ?? new Session(loaded.song, s.roles, s.tolerance)
    this.takes = back?.takes ?? new Takes()
    if (!back) this.octaves.clear()
    this.singsHere = this.session.myNotes().length > 0
    this.rapsHere = !this.singsHere && loaded.song.notes.some((n) => s.roles.includes(n.role))
    this.setMode(this.singsHere || this.rapsHere ? s.mode : 'all', false)
    this.tempo = engine.tempo()
    this.repeat = engine.loop()
    const kept = back?.repeat // the engine holds only the range; the kind comes from live.repeat
    this.kind = this.repeat?.phrase ? 'phrase' : this.repeat ? (kept?.kind ?? 'off') : kept?.kind === 'ab' ? 'ab' : 'off'
    this.section = this.kind === 'section' ? (kept?.section ?? null) : null
    this.pointA = this.kind === 'ab' ? (kept?.pointA ?? null) : null
    if (!wired.has(engine)) {
      wired.add(engine)
      engine.on('tick', (t) => {
        if (current) current.t = t
      })
      engine.on('enter', (n) => current?.mic && current.session.enter(current.loaded!.song.notes.indexOf(n)))
      engine.on('ended', () => current?.ended())
      // paused elsewhere (settings calibration): the transport and the pass follow
      engine.on('pause', () => current?.playing && current.pause())
    }
    if (!wired.has(pitch)) {
      wired.add(pitch)
      pitch.on('frame', (f) => current?.onFrame(f))
    }
    if (this.singsHere) await this.startMic()
    ctx.live = { songId: this.songId, song: loaded, session: this.session, takes: this.takes }
    this.t = engine.time()
    this.loaded = loaded
    if (auto) await this.play()
  }

  /** Song over: pause; with autoNext, go on to the next song. */
  private ended() {
    const ctx = getContext()
    const { library, settings, route } = ctx
    const s = settings.get()
    const all = library.songs()
    const at = all.findIndex((x) => x.id === this.songId)
    const next =
      s.autoNext && at >= 0 ? all.slice(at + 1).find((x) => library.isReady(x.id) && (!s.skipSilent || x.roles.some((r) => s.roles.includes(r)))) : undefined
    this.pause()
    if (!next) return
    leaveSession(ctx)
    ctx.autoplay = true
    route(`#/practice/${next.id}`)
  }

  private async startMic() {
    const { engine, pitch, settings } = getContext()
    this.mic =
      (await pitch.start(
        () => engine.time(),
        () => engine.latency(),
        settings.get().micDeviceId,
      )) === 'ok'
  }

  private async play() {
    const { engine, ensureHeadphoneSheet } = getContext()
    await ensureHeadphoneSheet()
    this.session.startPass()
    this.toMarker()
    this.frames = [] // the dot and the readout start afresh
    this.takes.cut()
    this.from = this.t
    await engine.play()
    this.playing = true
    if (this.isConnected) wake.set(true) // left the screen during engine.play: nobody would release it
  }

  private pause() {
    const { engine, history, settings } = getContext()
    this.playing = false // before engine.pause: its 'pause' event comes back here
    wake.set(false)
    engine.pause()
    const passed = this.mic && this.session.endPass()
    if (passed) history.recordPass(this.songId, settings.get().roles, passed).catch(console.error)
  }

  private back() {
    const ctx = getContext()
    leaveSession(ctx)
    ctx.route(ctx.returnTo ?? '#/songs')
  }

  /** Animation frame scheduler; tests swap it. */
  requestFrame = (cb: () => void) => void requestAnimationFrame(cb)
  private redrawQueued = false

  /** Frames only join the buffer; at most one redraw per animation frame (while playing the engine tick redraws). Paused: only the readout's. */
  private onFrame(f: PitchFrame) {
    this.session.frame(f)
    if (this.playing) {
      const vote = f.midi === null ? null : octaveVote(f.midi, f.t, this.session.myNotes())
      if (vote !== null) this.octaves.set(vote, (this.octaves.get(vote) ?? 0) + 1)
      this.frames.push(f)
      this.takes.add(f.t, f.midi)
      while (this.frames[0].t < f.t - 2) this.frames.shift()
      return
    }
    const s = performance.now() / 1000
    this.held.push({ s, midi: f.midi })
    while (this.held[0].s < s - 1) this.held.shift()
    if (this.redrawQueued) return
    this.redrawQueued = true
    this.requestFrame(() => {
      this.redrawQueued = false
      this.requestUpdate()
    })
  }

  private setMode(m: Mode, save = true) {
    const { engine, settings } = getContext()
    engine.setMode(m)
    if (save) settings.set({ mode: m })
    this.mode = m
  }

  private setTempo(t: Tempo) {
    getContext().engine.setTempo(t)
    this.tempo = t
  }

  /** The tempo choice opens just above its button, kept inside the screen (its width is fixed in CSS). */
  private placeTempo = (e: Event) => {
    if ((e as ToggleEvent).newState !== 'open') return
    const pop = e.currentTarget as HTMLElement
    const r = this.renderRoot.querySelector('[popovertarget="tempo"]')!.getBoundingClientRect()
    const w = 248
    pop.style.left = `${Math.max(8, Math.min(innerWidth - w - 8, r.left + r.width / 2 - w / 2))}px`
    pop.style.bottom = `${innerHeight - r.top + 8}px`
  }

  private seek(sec: number) {
    this.toMarker()
    getContext().engine.seek(sec)
    this.t = this.from = sec
  }

  /** Staff and roll follow the heard time again; a coast stops. */
  private toMarker() {
    this.stopCoast()
    this.view = null
  }

  /** Ends a running coast; true when one ran. */
  private stopCoast(): boolean {
    const was = this.coasting
    this.coastRun++
    this.coasting = false
    return was
  }

  /** Song time under x of canvas `c` with the view at `view`, and the x of its playhead spot. */
  private axis(c: HTMLCanvasElement): { at: (view: number, x: number) => number; spot: number } {
    const w = c.clientWidth
    if (c.closest('.roll')) return { at: (view, x) => rollTimeAt(w, view, x), spot: w * ROLL_SPOT }
    const { song } = this.loaded!
    const roles = getContext().settings.get().roles
    const ctx = c.getContext('2d')!
    return { at: (view, x) => staffTimeAt(ctx, song, roles, view, x), spot: staffSpot(ctx, song, roles) }
  }

  /** Moves the view as a finger moving `dx` px over `c` (left = later), within the song; false when it stood at an end. */
  private pan(c: HTMLCanvasElement, dx: number): boolean {
    const { at, spot } = this.axis(c)
    const from = this.view ?? this.heard()
    this.view = Math.min(this.loaded!.meta.durationSec, Math.max(0, at(from, spot - dx)))
    return this.view !== from
  }

  private down = (e: PointerEvent) => {
    if (this.playing || !this.loaded) return
    const c = e.currentTarget as HTMLCanvasElement
    c.setPointerCapture?.(e.pointerId)
    this.drag = { c, x0: e.clientX, last: e.clientX, moved: false, tap: !this.stopCoast(), recent: [[performance.now(), e.clientX]] }
  }

  private move = (e: PointerEvent) => {
    const d = this.drag
    if (!d || (!d.moved && Math.abs(e.clientX - d.x0) < TAP_PX)) return
    d.moved = true
    this.pan(d.c, e.clientX - d.last)
    d.last = e.clientX
    const now = performance.now()
    d.recent.push([now, e.clientX])
    while (d.recent.length > 2 && d.recent[0][0] < now - FLICK_MS) d.recent.shift()
  }

  private up = (e: PointerEvent) => {
    const d = this.drag
    if (!d) return
    this.move(e)
    this.drag = null
    if (d.moved) {
      const [[t0, x0], [t1, x1]] = [d.recent[0], d.recent[d.recent.length - 1]]
      const fresh = performance.now() - t1 < FLICK_MS // a finger held still before letting go does not coast
      if (fresh && t1 > t0) this.startCoast(d.c, ((x1 - x0) / (t1 - t0)) * 1000)
    } else if (d.tap && e.type === 'pointerup') this.tapAt(d.c, d.x0 - d.c.getBoundingClientRect().left)
  }

  private wheel = (e: WheelEvent) => {
    if (this.playing || !this.loaded) return
    e.preventDefault()
    this.stopCoast()
    const px = (e.deltaX || e.deltaY) * (e.deltaMode === 1 ? 16 : 1) // Firefox may count lines
    this.pan(e.currentTarget as HTMLCanvasElement, -px)
  }

  /** Coasts at `v` px/s, slowing down, one step per animation frame, until it stops, hits an end or something stops it. */
  private startCoast(c: HTMLCanvasElement, v: number) {
    const run = ++this.coastRun
    this.coasting = true
    let last = performance.now()
    const step = () => {
      if (run !== this.coastRun) return
      const now = performance.now()
      const [dx, left] = coast(v, (now - last) / 1000)
      ;[last, v] = [now, left]
      if (this.pan(c, dx) && v !== 0) this.requestFrame(step)
      else this.coasting = false
    }
    this.requestFrame(step)
  }

  /** Seek to the nearest onset (any role) within SNAP_SEC of the tap, else to the tap time. */
  private tapAt(c: HTMLCanvasElement, x: number) {
    const time = this.axis(c).at(this.view ?? this.heard(), x)
    const near = this.loaded!.song.notes.reduce<number | null>((a, n) => (a === null || Math.abs(n.start - time) < Math.abs(a - time) ? n.start : a), null)
    this.seek(Math.max(0, near !== null && Math.abs(near - time) <= SNAP_SEC ? near : time))
  }

  /**
   * Song time the singer hears now (drawing and readout use it; transport and seek keep `t`). Playing: the playback
   * position minus the delay; within the delay after `from` it stays there, as nothing is heard yet. Paused: the position.
   */
  private heard() {
    if (!this.playing) return this.t
    const late = this.t - getContext().pitch.delay()
    return this.t < this.from ? late : Math.max(late, this.from)
  }

  /** Phrase the playhead is in, or the last one started before it. */
  private phrase(): Phrase {
    const ps = this.loaded!.song.phrases
    return [...ps].reverse().find((p) => p.start <= this.t) ?? ps[0]
  }

  private setRange(kind: RepeatKind, range: Range | null) {
    this.toMarker()
    getContext().engine.setLoop(range)
    this.repeat = range
    this.kind = kind
  }

  /** Switch the repeat selector. The range is fixed now; Abschnitt and Einsatz also jump to their lead-in. */
  private pick(kind: RepeatKind) {
    const { song } = this.loaded!
    const now = this.heard()
    const roles = getContext().settings.get().roles
    if (kind === 'ab') return this.cycleAB(now)
    let range: Range | null = null
    if (kind === 'phrase') range = phraseRange(song, now)
    if (kind === 'einsatz') range = einsatzRange(song, roles, now)
    if (kind === 'section') {
      this.sectionsOpen = true // the list picks the section
      return
    }
    if (kind !== 'off' && !range) return // nothing to repeat: stay as is
    this.pointA = null
    this.setRange(kind, range)
    if (range?.leadIn) this.leadInTo(range.start)
  }

  /** Abschnitt repeat for `s` (chip or a tap on its progress bar segment), from its lead-in. */
  private pickSection(s: Section) {
    this.section = s
    this.pointA = null
    const t = trimSection(this.loaded!.song, s)
    this.setRange('section', leadInRange(t))
    this.leadInTo(t.start)
  }

  /** Seek to the lead-in landing before `start`. */
  private leadInTo(start: number) {
    const { engine } = getContext()
    this.toMarker()
    engine.seekLeadIn(start)
    this.t = this.from = engine.time()
  }

  /** What staff, roll and progress bar draw for the active repeat: its range (A without B: A to the song end) and flags. */
  private marks(): Marks | null {
    if (this.kind === 'ab' && !this.repeat)
      return this.pointA === null ? null : { start: this.pointA, end: this.loaded!.meta.durationSec, flags: [[this.pointA, 'A']] }
    if (!this.repeat) return null
    const { start, end } = this.repeat
    return {
      start,
      end,
      flags:
        this.kind === 'ab'
          ? [
              [start, 'A'],
              [end, 'B'],
            ]
          : [[start, this.repeatName()]],
    }
  }

  private repeatName(): string {
    return { off: '', phrase: `Phrase ${(this.repeat?.phrase?.index ?? 0) + 1}`, section: this.section?.name ?? '', einsatz: 'Einsatz', ab: 'A–B' }[this.kind]
  }

  /** One chip: set A, set B (starts the repeat), clear. */
  private cycleAB(now: number) {
    const { bars } = this.loaded!.song
    if (this.kind === 'ab' && this.repeat) {
      this.pointA = null
      return this.setRange('off', null)
    }
    const p = snapToBar(bars, now)
    if (this.kind !== 'ab' || this.pointA === null) {
      this.setRange('ab', null)
      this.pointA = p
    } else this.setRange('ab', abRange(bars, this.pointA, p, this.loaded!.meta.durationSec))
  }

  /** Skip targets from the heard time: previous = latest own span starting more than the lead-in before now, next = first whose lead-in landing lies after now. */
  private skipTargets(): { prev?: Span; next?: Span } {
    const { song } = this.loaded!
    const now = this.heard()
    const spans = ownSpans(song, getContext().settings.get().roles)
    return { prev: spans.filter((s) => s.start < now - LEAD_IN_SEC).at(-1), next: spans.find((s) => leadInStart(s.start, song.bars) > now) }
  }

  /** Seek to the lead-in before `start`; an Einsatz repeat moves along to `span`. */
  private skipTo(start: number, span?: Span) {
    if (span && this.kind === 'einsatz' && this.repeat?.start !== span.start) this.setRange('einsatz', leadInRange(span))
    this.leadInTo(start)
  }

  /**
   * The jump button on the repeat line: the first sung note of any role (`introSkip`), then my first entry (`toMine`),
   * each while the playback time is before its lead-in landing. The playback position, not the heard time: right after
   * the jump the heard time still lies the delay before the landing.
   */
  private jumpTarget(): { label: string; start: number; span?: Span } | null {
    const { song } = this.loaded!
    const before = (start: number) => this.t < leadInStart(start, song.bars) - 0.05
    const first = Math.min(...song.notes.map((n) => n.start))
    if (first < Infinity && before(first)) return { label: 'Intro überspringen', start: first }
    const mine = ownSpans(song, getContext().settings.get().roles)[0]
    return mine && before(mine.start) ? { label: 'Zu meinem Einsatz', start: mine.start, span: mine } : null
  }

  /** `{name} · {m:ss}–{m:ss}`; A–B with A only: `A {m:ss} · B noch nicht gesetzt`; '' without a repeat. */
  private status(): string {
    if (this.kind === 'ab' && !this.repeat) return this.pointA === null ? '' : `A ${clock(this.pointA)} · B noch nicht gesetzt`
    if (!this.repeat) return ''
    return `${this.repeatName()} · ${clock(this.repeat.start)}–${clock(this.repeat.end)}`
  }
  /** Big note of the last second, target label, countdown or rap text; meter dot (newest frame) and mark (the mean). */
  private readout() {
    const s = getContext().settings.get()
    const { song } = this.loaded!
    const t = this.heard()
    let d = liveDeviation(song, s.roles, t, this.frames)
    if (!this.playing) {
      // song time stands still: wall clock frames against my note at the marker, else my next one
      const now = performance.now() / 1000
      const target = song.notes.find((n) => s.roles.includes(n.role) && !n.spoken && n.end > t)
      d = target ? heldDeviation(target, now, this.held) : null
      const sung = this.held.findLast((f) => f.midi !== null && f.s >= now - 0.15)
      if (!target && sung) return { big: noteName(sung.midi!), label: '', text: '', cents: null, mean: null }
    }
    const rap = song.notes.some((n) => n.spoken && s.roles.includes(n.role) && n.start <= t && t < n.end)
    if (!d) return { big: '–', label: '', text: rap ? 'Rap · ohne Bewertung' : entryCountdown(song, s.roles, t, this.tempo), cents: null, mean: null }
    return { big: noteName(d.sungMidiFolded), label: `Ziel ${noteName(d.note.midi)}`, text: '', cents: d.cents, mean: d.meanCents }
  }

  render() {
    const loaded = this.loaded
    if (!loaded) return ''
    const { library, settings, openSettings, route } = getContext()
    const s = settings.get()
    const { bars, key, bpm } = loaded.song
    // the bars the canvas shows; before that (and without a canvas context) the regular page of the canvas width
    const per = barsPerPage(this.renderRoot.querySelector<HTMLElement>('.staff canvas')?.clientWidth ?? 0)
    const [first, count] = this.page ?? [pageOf(bars, this.heard(), per) * per, per]
    const firstBar = first + 1
    const lastBar = first + count
    const readout = this.readout()
    const mine = library
      .roles()
      .filter((x) => s.roles.includes(x.id))
      .map((x) => x.name)
      .join(', ')
    const dur = loaded.meta.durationSec
    const status = this.status()
    const sections = loaded.song.sections.length > 0
    const marks = this.marks()
    const pct = (sec: number) => `${(sec / dur) * 100}%`
    const skip = this.skipTargets()
    const jump = this.jumpTarget()
    // paused: the roll's window around the view time
    const span = rollWindow(this.renderRoot.querySelector<HTMLElement>('.roll canvas')?.clientWidth ?? 0)
    const at = (this.view ?? this.heard()) - span * ROLL_SPOT
    const view = this.playing ? null : [Math.max(0, at), Math.min(dur, at + span)]
    return html`<header>
      <button class="round" aria-label="Zurück zur Auswahl" @click=${this.back}>${BACK}</button>
      <div>
        <h1>Lied ${loaded.meta.number} · ${loaded.meta.title}</h1>
        <p>Takt ${firstBar === lastBar ? firstBar : `${firstBar}–${lastBar}`} · ${key} · ${Math.round((bpm * this.tempo) / 100)} BPM</p>
      </div>
      ${
        this.mic && !this.playing && this.session.passes().length
          ? html`<button class="round" aria-label="Auswertung" @click=${() => route(`#/results/${this.songId}`)}>${CHART}</button>`
          : ''
      }
      <button class="round" aria-label="Einstellungen" @click=${openSettings}>${GEAR}</button>
    </header>
    ${
      this.rapsHere
        ? html`<p class="note" role="status">Deine Rolle rappt hier: Text und Rhythmus, ohne Bewertung.</p>`
        : !this.singsHere
          ? html`<p class="note" role="status">Deine Rolle singt hier nicht. Nur Zuhören.</p>`
          : !this.mic
            ? html`<p class="note" role="alert">Mikrofon nicht erlaubt: Lied ohne Bewertung. <button @click=${() => this.startMic()}>Nochmal versuchen</button></p>`
            : ''
    }
    <div class="mode" role="group" aria-labelledby="vt"><span id="vt">Voicetrack</span>${MODES.map(
      ([m, label]) =>
        html`<button aria-pressed=${this.mode === m} ?disabled=${!this.singsHere && !this.rapsHere} @click=${() => this.setMode(m)}>${label}</button>`,
    )}</div>
    <section class="card staff">
      <div class="legend"><span><i></i>Meine Stimme · ${mine}</span><span><i class="other"></i>Andere</span></div>
      <canvas role="img" aria-label="Noten, Takt ${firstBar === lastBar ? firstBar : `${firstBar} bis ${lastBar}`}" @pointerdown=${this.down} @pointermove=${this.move} @pointerup=${this.up} @pointercancel=${this.up} @wheel=${this.wheel}></canvas>
    </section>
    <section class="card roll"><canvas role="img" aria-label="Tonhöhen-Verlauf" @pointerdown=${this.down} @pointermove=${this.move} @pointerup=${this.up} @pointercancel=${this.up} @wheel=${this.wheel}></canvas></section>
    <section class="card readout">
      <div class="line"><span><big>${readout.big}</big><small>${readout.label}</small></span><strong>${readout.text}</strong></div>
      <div class="meter">
        <div class="band" style="left:${50 - s.tolerance / 2}%;width:${s.tolerance}%"></div>
        <div class="tick"></div>
        ${readout.cents === null ? '' : html`<div class="dot" style="left:${50 + Math.max(-100, Math.min(100, readout.cents)) / 2}%"></div>`}
        ${readout.mean === null ? '' : html`<div class="mark" style="left:${50 + Math.max(-100, Math.min(100, readout.mean)) / 2}%"></div>`}
      </div>
      <div class="ends"><span>tief</span><span>hoch</span></div>
    </section>
    <div class="transport">
      <div class="repeat" role="group" aria-label="Wiederholen">
        <div class="line">
          <span class="label">Wiederholen</span>
          <p class="status" role="status">${status}</p>
          ${
            !this.playing && this.view !== null
              ? html`<button class="intro" @click=${() => this.toMarker()}>Zum Marker</button>`
              : jump === null
                ? ''
                : html`<button class="intro" @click=${() => this.skipTo(jump.start, jump.span)}>${jump.label}</button>`
          }
        </div>
        <div class="chips">
          ${CHIPS.filter(([k]) => k !== 'section' || sections).map(
            ([k, label]) =>
              html`<button class="chip" data-kind=${k} aria-pressed=${k === 'off' ? this.kind === 'off' : this.kind === k} @click=${() => this.pick(k)}>${k === 'ab' && this.kind === 'ab' && !this.repeat ? 'B setzen' : label}</button>`,
          )}
          <button class="toggle" aria-pressed=${s.autoNext} @click=${() => {
            settings.set({ autoNext: !s.autoNext })
            this.requestUpdate()
          }}>Nächstes Lied</button>
        </div>
      </div>
      <div class="progress">
        <span>${clock(this.t)}</span>
        <div class="track">
          ${
            sections
              ? html`<div class="segs">${loaded.song.sections.map(
                  (x) =>
                    html`<button class="seg" aria-pressed=${this.kind === 'section' && this.section?.start === x.start} style="left:${pct(x.start)};right:${pct(dur - x.end)}" @click=${() => this.pickSection(x)}>${x.name}</button>`,
                )}</div>`
              : ''
          }
          <div class="bar">
            ${
              marks
                ? html`<div class="dim" style="left:0;right:${pct(dur - marks.start)}"></div>
                    <div class="dim" style="left:${pct(marks.end)};right:0"></div>
                    ${this.repeat?.leadIn ? html`<div class="leadin" style="left:${pct(leadInStart(marks.start, bars))};right:${pct(dur - marks.start)}"></div>` : ''}
                    <div class="range" style="left:${pct(marks.start)};right:${pct(dur - marks.end)}"></div>`
                : ''
            }
            ${view ? html`<div class="view" style="left:${pct(view[0])};right:${pct(dur - view[1])}"></div>` : ''}
            <input type="range" aria-label="Position" aria-valuetext=${clock(this.t)} min="0" max=${dur} step="0.1" .value=${String(this.t)} @input=${(e: Event) => this.seek(+(e.target as HTMLInputElement).value)} />
          </div>
        </div>
        <span>${clock(dur)}</span>
      </div>
      <div class="buttons">
        <button class="round" aria-label="Zurück zum Anfang der Phrase" @click=${() => this.seek(this.phrase().start)}>${TO_START}</button>
        <button class="round" aria-label="Zum vorigen Einsatz" ?disabled=${!skip.prev} @click=${() => skip.prev && this.skipTo(skip.prev.start, skip.prev)}>${SKIP_PREV}</button>
        <button class="round main" aria-label=${this.playing ? 'Pause' : 'Abspielen'} @click=${() => (this.playing ? this.pause() : this.play())}>${this.playing ? PAUSE : PLAY}</button>
        <button class="round" aria-label="Zum nächsten Einsatz" ?disabled=${!skip.next} @click=${() => skip.next && this.skipTo(skip.next.start, skip.next)}>${SKIP_NEXT}</button>
        <button class="round" popovertarget="tempo" aria-label="Tempo ${this.tempo} Prozent" @click=${() => POPOVER || this.setTempo(TEMPOS[(TEMPOS.indexOf(this.tempo) + 1) % TEMPOS.length])}>${this.tempo}%</button>
        <div id="tempo" class="tempo-pick" popover role="group" aria-label="Tempo" @beforetoggle=${this.placeTempo}>
          ${TEMPOS.map(
            (v) =>
              html`<button popovertarget="tempo" popovertargetaction="hide" aria-pressed=${v === this.tempo} @click=${() => this.setTempo(v)}>${v}%</button>`,
          )}
        </div>
        ${this.singsHere ? html`<span class="mic ${this.mic ? 'on' : ''}" role="img" aria-label=${this.mic ? 'Mikrofon aktiv' : 'Mikrofon aus'}>${this.mic ? MIC : MIC_OFF}</span>` : ''}
      </div>
    </div>
    ${
      this.sectionsOpen
        ? html`<gu-section-sheet .song=${loaded.song} .roles=${s.roles} .active=${this.kind === 'section' ? this.section : null}
            .here=${sectionAt(loaded.song, this.heard())} @close=${() => (this.sectionsOpen = false)}
            @pick=${(e: CustomEvent<Section>) => {
              this.sectionsOpen = false
              this.pickSection(e.detail)
            }}></gu-section-sheet>`
        : ''
    }`
  }
}

customElements.define('gu-practice', GuPractice)
