import { css, html, LitElement, nothing, svg } from 'lit'
import { keyed } from 'lit/directives/keyed.js'
import type { RoleId } from '../../core/content'
import { CUE_DEFAULTS, type Cue, groupTurns, hintText, repeatRange, type Turn } from '../../core/cue'
import type { ScriptItem } from '../../core/types'
import { getContext } from '../context'
import { type Dialog, type DialogDeps, openDialog, unlockAudio } from '../dialog'
import { announceScreen } from '../focus'
import { icon, shapes } from '../icons'
import type { DialogSettings } from '../settings'
import { oneDecimalDe } from '../settings-sheet'
import '../settings-sheet'
import { wake } from '../wake-lock'
import { lineCount, runRoute, sceneNo } from './text'

/** Line text with its inline directions `[x]` as italic direction spans, brackets removed. */
const inline = (text: string) => text.split(/(\[[^\]]*\])/).map((p) => (p.startsWith('[') ? html`<span class="inl">${p.slice(1, -1)}</span>` : p))

/** A line of one of my roles. */
const isMine = (i: ScriptItem, roles: RoleId[]) => i.type === 'line' && roles.includes(i.role)

/** A direction names one of my roles as a whole word (directions carry no role). */
const forMe = (text: string, myNames: string[]) =>
  myNames.some((n) => new RegExp(`(?<![\\p{L}\\p{N}])${n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\p{N}])`, 'u').test(text))

const BACK = icon(shapes.back, 20)
const SLIDERS = icon(shapes.sliders, 20)
const PREV = icon(shapes.toStart)
const SKIP = icon(
  svg`<g fill="currentColor" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M5 5v14l10-7z"/><path d="M19 5v14" stroke-linecap="round"/></g>`,
  18,
)
const PAUSE = icon(shapes.pause, 26)
const PAUSE_S = icon(shapes.pause)
const PLAY = icon(shapes.play, 26)
const NEXT = icon(
  svg`<path d="M5 12h14M13 6l6 6-6 6" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>`,
  20,
)
const MIC = icon(shapes.mic, 16)
const EYE = icon(
  svg`<g fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></g>`,
  18,
)
const SPEAKER = icon(
  svg`<g fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M11 5L6 9H2v6h4l5 4z"/><path d="M15.5 8.5a5 5 0 010 7M19 5a10 10 0 010 14"/></g>`,
  18,
)
const NOTE = icon(
  svg`<g fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18V5l11-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="17" cy="16" r="3"/></g>`,
)
const ALERT = icon(
  svg`<g fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v6M12 16.5v.5"/></g>`,
  18,
)
const REPEAT = icon(
  svg`<g fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 2l4 4-4 4"/><path d="M3 11V9a3 3 0 013-3h15"/><path d="M7 22l-4-4 4-4"/><path d="M21 13v2a3 3 0 01-3 3H3"/></g>`,
  18,
)
const CLOSE = icon(svg`<path d="M6 6l12 12M18 6L6 18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>`, 16)
const WAVE = (w: number, h: number) =>
  html`<svg class="wave" width=${w} height=${h} viewBox="0 0 44 20" aria-hidden="true"><g fill="currentColor"><rect x="0" y="7" width="4" height="6" rx="2"/><rect x="8" y="3" width="4" height="14" rx="2"/><rect x="16" y="0" width="4" height="20" rx="2"/><rect x="24" y="5" width="4" height="10" rx="2"/><rect x="32" y="2" width="4" height="16" rx="2"/><rect x="40" y="7" width="4" height="6" rx="2"/></g></svg>`

const PAST = 14
/** The key went to a button or field: Space is theirs, not the run's. */
const isOnControl = (e: Event) => {
  const path = e.composedPath()
  // a row keeps Space for Weiter/pause (focus returns to it when its sheet closes); a modal over the screen keeps it for itself
  return path.some((x) => x instanceof HTMLDialogElement) || (path[0] as Element | undefined)?.closest?.('button:not(.row), input, select, textarea, a') != null
}

/** Run-through `#/text/{sceneId}[/{itemId}]` (artboards D2–D4, Desktop D2). The shell sets `sceneId` and `itemId`; tests set `deps`. */
export class GuRun extends LitElement {
  static properties = {
    sceneId: {},
    itemId: {},
    dialog: { state: true },
    revealed: { state: true },
    settingsOpen: { state: true },
    selected: { state: true },
  }
  static styles = css`
    :host { position: relative; display: flex; flex-direction: column; gap: 10px; box-sizing: border-box; height: 100vh; height: 100dvh; padding: 16px; overflow-y: auto; /* scrolls only when large text no longer fits */
      background: var(--bg); color: var(--text); font-family: var(--font-body); }
    button { font: inherit; color: inherit; cursor: pointer; border: 0; }
    button:disabled { cursor: default; opacity: 0.5; }
    .round { width: 52px; height: 52px; border-radius: 26px; background: var(--surface); color: var(--text); display: flex; align-items: center; justify-content: center; flex: none; }
    header { display: flex; align-items: center; gap: 10px; flex: none; }
    header .round { width: 44px; height: 44px; border-radius: 22px; }
    header div { flex: 1; min-width: 0; }
    h1 { margin: 0; font-family: var(--font-display); font-size: 17px; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .progress { height: 3px; border-radius: 2px; background: var(--line); margin-top: 6px; }
    .progress i { display: block; height: 100%; border-radius: 2px; background: var(--text); }
    .missed { display: flex; align-items: center; gap: 10px; background: var(--ink); border-radius: 12px; padding: 8px 12px; font-size: 13px; flex: none; color: var(--warn); }
    .missed span { flex: 1; color: var(--text); }
    .missed button { background: transparent; color: var(--warn); font-weight: 700; min-height: 32px; }
    .layout { flex: 1; min-height: 0; display: flex; gap: 24px; }
    nav { display: none; }
    main { flex: 1; min-width: 0; min-height: 0; display: flex; flex-direction: column; gap: 8px; }
    .past { flex: 1 1 0; min-height: 0; display: flex; flex-direction: column; justify-content: flex-end; gap: 8px; overflow: hidden;
      mask-image: linear-gradient(to bottom, transparent, #000 40px); -webkit-mask-image: linear-gradient(to bottom, transparent, #000 40px); }
    .past > * { flex: none; padding: 0 4px; }
    .inl { font-style: italic; color: var(--muted); }
    .dir { font-size: 14px; font-style: italic; line-height: 1.4; color: var(--muted); }
    .who { font-size: 12px; font-weight: 700; color: var(--other); }
    .who.me { color: var(--accent); }
    .said { font-size: 16px; line-height: 1.4; margin-top: 1px; }
    .current { flex: 0 1 auto; min-height: 0; overflow-y: auto; display: flex; flex-direction: column; box-sizing: border-box; }
    .big { font-family: var(--font-display); font-size: 23px; font-weight: 500; line-height: 1.35; }
    .play { background: var(--card); color: var(--ink); border-radius: 18px; padding: 14px 14px 16px; gap: 8px; }
    .play .top { display: flex; align-items: center; justify-content: space-between; }
    .chip { height: 26px; padding: 0 12px; border-radius: 13px; background: var(--bg); color: var(--text); display: flex; align-items: center; font-size: 13px; font-weight: 700; }
    .wave { color: var(--bg); }
    .next { border: 2px dashed var(--accent); border-radius: 14px; padding: 8px 12px; display: flex; align-items: center; gap: 10px; flex: none; color: var(--accent); }
    .next b { flex: 1; font-size: 13px; }
    .next span { font-size: 12px; color: var(--muted); }
    .turn { background: var(--accent); color: var(--ink); border-radius: 20px; padding: 14px; gap: 10px; }
    .turn .top { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
    .turn h2 { margin: 0; font-family: var(--font-display); font-size: 20px; font-weight: 600; }
    .status { display: flex; align-items: center; gap: 6px; font-size: 13px; font-weight: 700; }
    .status .wave { color: var(--ink); }
    .hidden { display: flex; flex-direction: column; gap: 8px; padding: 6px 0; }
    .hidden i { height: 14px; border-radius: 7px; background: var(--ink); opacity: 0.18; width: 92%; }
    .hidden i + i { width: 58%; }
    .acts { display: flex; gap: 8px; flex-wrap: wrap; }
    .acts button { flex: 1; height: 44px; border-radius: 22px; border: 2px solid var(--ink); background: transparent; color: var(--ink); font-size: 14px; font-weight: 700; display: flex; align-items: center; justify-content: center; gap: 6px; }
    .level { display: flex; align-items: center; gap: 8px; font-size: 12px; }
    .meter { flex: 1; height: 6px; border-radius: 3px; background: var(--accent-deep); overflow: hidden; }
    .meter i { display: block; height: 100%; border-radius: 3px; background: var(--ink); }
    .dir.me { color: var(--accent); }
    .direction { border: 1px solid var(--line); border-radius: 14px; padding: 10px 12px; gap: 6px; }
    .label { font-size: 11px; font-weight: 700; letter-spacing: 0.06em; text-transform: uppercase; color: var(--muted); }
    .direction.me { border: 2px solid var(--accent); }
    .direction.me .label { color: var(--accent); }
    .direction p { margin: 0; font-size: 16px; font-style: italic; line-height: 1.4; }
    .run { height: 3px; border-radius: 2px; background: var(--line); overflow: hidden; }
    .run i { display: block; height: 100%; background: var(--muted); transform-origin: left; animation: run linear forwards; }
    @keyframes run { from { transform: scaleX(0); } to { transform: scaleX(1); } }
    .song { background: var(--card); color: var(--ink); border-radius: 20px; padding: 14px; gap: 12px; }
    .song .top { display: flex; align-items: center; gap: 12px; }
    .song .disc { width: 44px; height: 44px; border-radius: 22px; background: var(--bg); color: var(--text); display: flex; align-items: center; justify-content: center; flex: none; }
    .song small { display: block; font-size: 12px; font-weight: 700; color: var(--bg); }
    .song strong { display: block; font-family: var(--font-display); font-size: 20px; font-weight: 600; margin-top: 2px; }
    .song .acts button { height: 48px; border-radius: 24px; border-color: var(--bg); color: var(--bg); }
    .song .acts button.go { background: var(--accent); border-color: var(--accent); color: var(--ink); }
    .controls { display: flex; align-items: center; justify-content: space-between; flex: none; }
    .controls .main { width: 64px; height: 64px; border-radius: 32px; background: var(--accent); color: var(--ink); }
    .controls .pill { height: 52px; padding: 0 14px; border-radius: 26px; background: var(--surface); display: flex; align-items: center; gap: 6px; font-size: 13px; font-weight: 700; }
    .controls .rate { font-size: 13px; font-weight: 700; }
    .controls .weiter { flex: 1; margin: 0 12px; height: 60px; border-radius: 30px; background: var(--card); color: var(--ink); font-size: 17px; font-weight: 700; display: flex; align-items: center; justify-content: center; gap: 8px; }
    .controls .spacer { width: 52px; flex: none; }
    /* paused scene view (artboards T1–T3) */
    .paused-hint { display: flex; align-items: center; gap: 8px; font-size: 12px; color: var(--muted); padding: 0 4px; flex: none; }
    .flow { flex: 1; min-height: 0; overflow-y: auto; overscroll-behavior: contain; position: relative; display: flex; flex-direction: column; gap: 4px; }
    .flow.open::after { content: ''; flex: none; height: 150px; } /* the last rows can scroll above the sheet */
    .row { display: block; width: 100%; min-height: 44px; box-sizing: border-box; flex: none; text-align: left; background: transparent; border-left: 4px solid transparent; border-radius: 0 12px 12px 0; padding: 6px 10px; }
    .row.in { border-left-color: var(--accent); }
    .current.in { border-left: 6px solid var(--accent); }
    .row[aria-expanded='true'] { background: var(--surface); }
    .row.before .said { color: var(--muted); }
    .row .who, .row .said, .row .dir { display: block; }
    .row .said { color: var(--text); }
    .row .hidden, .first .hidden { gap: 6px; padding: 5px 0 3px; }
    .row .hidden i, .first .hidden i { height: 12px; border-radius: 6px; background: var(--text); opacity: 0.3; }
    .song-row { display: flex; align-items: center; gap: 8px; font-size: 14px; font-weight: 700; color: var(--muted); }
    .here { display: flex; align-items: center; gap: 8px; font-size: 12px; font-weight: 700; padding: 6px 4px 2px; flex: none; }
    .here i { flex: 1; border-top: 1.5px dashed currentColor; }
    .tag { align-self: flex-start; flex: none; height: 20px; padding: 0 8px; margin-top: 4px; border-radius: 6px; background: var(--accent); color: var(--ink); font-size: 11px; font-weight: 700; display: flex; align-items: center; }
    .repeat { display: flex; align-items: center; gap: 8px; height: 44px; box-sizing: border-box; border: 2px solid var(--accent); border-radius: 22px; padding: 0 4px 0 14px; color: var(--accent); flex: none; }
    .repeat span { flex: 1; font-size: 14px; font-weight: 700; }
    .repeat .round { width: 36px; height: 36px; border-radius: 18px; }
    .sheet { position: absolute; left: 0; right: 0; bottom: 0; z-index: 1; max-width: 760px; margin: 0 auto; box-sizing: border-box; background: var(--surface); border-radius: 22px 22px 0 0;
      padding: 10px 16px calc(22px + env(safe-area-inset-bottom)); display: flex; flex-direction: column; gap: 12px; box-shadow: 0 -10px 28px rgba(8, 30, 60, 0.5); animation: sheet-up 220ms ease-out; }
    @keyframes sheet-up { from { transform: translateY(100%); } to { transform: none; } }
    @media (prefers-reduced-motion: reduce) { .sheet { animation: none; } }
    .grip { width: 40px; height: 4px; border-radius: 2px; background: var(--line); align-self: center; }
    .first { display: flex; flex-wrap: wrap; padding: 0 4px; font-size: 14px; line-height: 1.35; }
    .first .who { flex-basis: 100%; }
    .first .said, .first .dir, .first .song-row { flex: 0 1 auto; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .first .hidden { flex: 1; }
    .first .more { flex: none; white-space: pre; color: var(--muted); }
    .sheet-acts { display: flex; gap: 6px; }
    .sheet-acts button { flex: 1; height: 48px; border-radius: 24px; background: var(--line); color: var(--text); font-size: 14px; font-weight: 700; display: flex; align-items: center; justify-content: center; gap: 6px; }
    .sheet-acts button[aria-pressed='true'] { background: var(--accent); color: var(--ink); }
    .sheet-acts .here-btn { flex: 1.2; background: var(--card); color: var(--ink); }
    /* phone turned sideways: less chrome, more text */
    @media (max-height: 500px) {
      :host { padding: 8px 16px; gap: 6px; }
      header .round { width: 40px; height: 40px; }
      .big { font-size: 19px; }
      .round { width: 44px; height: 44px; }
      .controls .main { width: 52px; height: 52px; }
      .controls .pill { height: 44px; }
      .controls .weiter { height: 48px; }
    }
    @media (min-width: 960px) {
      :host { padding: 24px 40px; max-width: 1200px; margin: 0 auto; }
      h1 { font-size: 26px; }
      .progress { height: 4px; }
      nav { display: flex; flex-direction: column; gap: 6px; flex: 0 1 300px; overflow-y: auto; }
      nav h2 { margin: 0 0 4px; font-family: var(--font-display); font-size: 20px; font-weight: 600; }
      nav button { display: flex; align-items: center; gap: 12px; border-radius: 14px; padding: 8px 12px; min-height: 48px; background: var(--surface); text-align: left; }
      nav button[aria-current='page'] { background: var(--card); color: var(--ink); }
      nav .n { width: 30px; height: 30px; border-radius: 15px; background: var(--bg); color: var(--text); display: flex; align-items: center; justify-content: center; font-weight: 700; font-size: 13px; flex: none; }
      nav [aria-current='page'] .n { background: var(--accent); color: var(--ink); }
      nav .t { flex: 1; min-width: 0; font-size: 14px; font-weight: 700; }
      nav .m { font-size: 12px; flex: none; }
      main { max-width: 760px; position: relative; } /* the sheet covers the flow column, not the scene list */
      .big { font-size: 24px; }
      .controls { justify-content: flex-start; gap: 10px; }
      .controls .weiter { flex: none; margin: 0; padding: 0 28px; }
      .controls .spacer { display: none; }
    }
  `

  declare sceneId: string
  declare itemId: string
  declare dialog: Dialog | null
  /** First item id of the turn whose line was revealed. */
  declare revealed: string | null
  declare settingsOpen: boolean
  /** Item tapped in the paused scene view: its turn has the sheet. */
  declare selected: string | null
  /** Controller seams; tests swap them. */
  deps?: DialogDeps
  private opening = 0
  /** Cue-affecting settings when the sheet opened. */
  private optionsBefore = ''
  /** Paused position the flow last scrolled to. */
  private scrolledTo = ''

  constructor() {
    super()
    this.sceneId = ''
    this.itemId = ''
    this.dialog = null
    this.revealed = null
    this.settingsOpen = false
    this.selected = null
    // a tap outside the rows and the sheet closes the sheet
    this.addEventListener('click', (e) => {
      if (this.selected && !e.composedPath().some((n) => n instanceof Element && n.hasAttribute('data-keep'))) this.selected = null
    })
  }

  connectedCallback() {
    super.connectedCallback()
    window.addEventListener('keydown', this.onKey)
    window.addEventListener('keyup', this.onKeyUp)
    document.addEventListener('visibilitychange', this.onHidden)
  }

  disconnectedCallback() {
    super.disconnectedCallback()
    window.removeEventListener('keydown', this.onKey)
    window.removeEventListener('keyup', this.onKeyUp)
    document.removeEventListener('visibilitychange', this.onHidden)
    this.opening++
    this.dialog?.dispose()
    this.dialog = null
    wake.set(false)
  }

  updated(changed: Map<string, unknown>) {
    if ((changed.has('sceneId') || changed.has('itemId')) && this.sceneId) this.open().catch(console.error)
    this.scrollToHere()
    if (changed.has('selected')) this.focusSheet(changed.get('selected') as string | null)
    if (changed.has('dialog') && this.dialog) announceScreen(this.renderRoot) // the shell finds no heading: the scene loads after its first render
  }

  /** The row sheet opened: focus its first button. It closed with focus inside: back to the row. */
  private focusSheet(was: string | null) {
    const root = this.renderRoot as ShadowRoot
    if (this.selected) root.querySelector<HTMLElement>('.sheet button')?.focus()
    else if (was && !root.activeElement) root.querySelector<HTMLElement>(`button.row[data-id="${CSS.escape(was)}"]`)?.focus()
  }

  /** Paused at a new position: the flow scrolls the `here` marker into the upper third. */
  private scrollToHere() {
    const cue = this.dialog?.cue
    const key = cue?.state === 'paused' ? `${cue.sceneId}/${cue.position().itemId}` : ''
    if (key === this.scrolledTo) return
    this.scrolledTo = key
    const here = this.renderRoot.querySelector<HTMLElement>('.here')
    const flow = here?.parentElement
    if (here && flow) flow.scrollTop = here.offsetTop - flow.clientHeight / 4
  }

  private async open() {
    const n = ++this.opening
    this.dialog?.dispose()
    this.dialog = null
    this.selected = null
    // back from `Lied üben`: resume at the song item instead of paused
    const ctx = getContext()
    const back = ctx.returnTo === runRoute(this.sceneId, this.itemId)
    if (back) ctx.returnTo = null
    const d = await openDialog(ctx, { sceneId: this.sceneId, itemId: this.itemId || undefined, paused: !back }, () => this.changed(), this.deps)
    if (n !== this.opening) return d.dispose()
    this.dialog = d
  }

  private changed() {
    const state = this.dialog?.cue.state
    wake.set(state !== undefined && state !== 'paused' && state !== 'done')
    if (state === 'done') {
      getContext().route('#/text')
      return
    }
    this.requestUpdate()
  }

  private send(type: 'tap' | 'skip' | 'back' | 'prompt' | 'pause' | 'resume') {
    if (type === 'resume' || type === 'tap') unlockAudio()
    this.selected = null
    this.dialog?.send({ type })
  }

  private mine() {
    const s = this.dialog?.cue.state
    return s === 'waiting' || s === 'speaking' || s === 'prompting'
  }

  /** Space bar: `Weiter` in my turn, pause/resume elsewhere. Escape closes the sheet. */
  private onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape' && !this.settingsOpen) this.selected = null
    if (e.key !== ' ' || e.repeat || !this.dialog || this.settingsOpen || isOnControl(e)) return
    e.preventDefault() // no scrolling
    if (this.mine()) this.send('tap')
    else this.send(this.dialog.cue.state === 'paused' ? 'resume' : 'pause')
  }
  private onKeyUp = (e: KeyboardEvent) => {
    if (e.key === ' ' && !this.settingsOpen && !isOnControl(e)) e.preventDefault()
  }

  /** Phone locked or app switched: pause, which also stores the position. */
  private onHidden = () => {
    const s = this.dialog?.cue.state
    if (document.visibilityState === 'hidden' && s && s !== 'paused' && s !== 'done') this.send('pause')
  }

  private openSettings() {
    const s = this.dialog?.cue.state
    if (s && s !== 'paused' && s !== 'done') this.send('pause')
    this.optionsBefore = this.cueOptions()
    this.settingsOpen = true
  }

  /** The settings the cue is entered with. */
  private cueOptions() {
    const { showDirections, shortSongs } = getContext().settings.get().dialog
    return `${showDirections}/${shortSongs}`
  }

  /** Directions or short songs changed: the cue starts again at the current turn with them. */
  private closeSettings() {
    this.settingsOpen = false
    if (this.cueOptions() !== this.optionsBefore) this.dialog?.restart()
  }

  private practiceSong(songId: string) {
    const ctx = getContext()
    const { sceneId, itemId } = this.dialog!.cue.position()
    ctx.returnTo = runRoute(sceneId, itemId)
    ctx.route(`#/practice/${songId}`)
  }

  render() {
    const d = this.dialog
    if (!d) return ''
    const { library, settings } = getContext()
    const s = settings.get()
    const { cue } = d
    const scenes = d.loaded.script.scenes
    const si = Math.max(
      0,
      scenes.findIndex((x) => x.id === cue.sceneId),
    )
    const scene = scenes[si]
    const flow = scene.items.filter((i) => s.dialog.showDirections || i.type !== 'direction')
    const first = cue.turn[0]
    const at = first ? flow.indexOf(first) : flow.length
    const past = flow.slice(Math.max(0, at - PAST), Math.max(0, at))
    const turns = groupTurns(flow, s.roles)
    const turnAt = first ? turns.findIndex((t) => t.includes(first)) : turns.length
    const names = new Map(library.roles().map((r) => [r.id, r.name]))
    const mine = (i: ScriptItem) => isMine(i, s.roles)
    const myNames = s.roles.map((id) => names.get(id) ?? id)
    const no = sceneNo(scene, si)
    const range = repeatRange(d.loaded.script, d.options)
    const fromIdx = range ? flow.findIndex((x) => x.id === range.from) : -1
    const toIdx = range ? flow.findIndex((x) => x.id === range.to) : -1
    const inRange = (i: ScriptItem) => {
      const k = flow.indexOf(i)
      return !!range && fromIdx <= k && k <= toIdx
    }
    const stored = s.dialogRepeats[cue.sceneId]
    const v: View = { names, roles: s.roles, myNames, hint: s.dialog.hint, ends: { from: stored?.from && range?.from, to: stored?.to && range?.to } }
    const paused = cue.state === 'paused'
    const selected = paused ? turns.find((t) => t.some((i) => i.id === this.selected)) : undefined
    const endTag = (t: Turn, end: 'from' | 'to') => (t.some((i) => i.id === v.ends[end]) ? TAG[end] : '')
    return html`<header>
        <button class="round" aria-label="Zurück zur Auswahl" @click=${() => getContext().route('#/text')}>${BACK}</button>
        <div>
          <h1>Szene ${no}${scene.title ? ` · ${scene.title}` : ''}</h1>
          <div class="progress" role="img" aria-label="Fortschritt in der Szene: ${turnAt + 1} von ${turns.length}"><i style="width:${turns.length ? (100 * (turnAt + 1)) / turns.length : 0}%"></i></div>
        </div>
        <button class="round" aria-label="Einstellungen" @click=${this.openSettings}>${SLIDERS}</button>
      </header>
      ${
        d.missed
          ? html`<div class="missed" role="status">${ALERT}<span>Nichts gehört, nach ${d.options.hardTimeoutMs / 1000} s weitergemacht.</span><button @click=${() => this.send('back')}>Nochmal</button></div>`
          : ''
      }
      <div class="layout">
        <nav aria-label="Szenen">
          <h2>Szenen</h2>
          ${scenes.map(
            (x, i) => html`<button aria-current=${x.id === scene.id ? 'page' : nothing} @click=${() => {
              unlockAudio()
              getContext().route(runRoute(x.id))
            }}>
              <span class="n">${sceneNo(x, i)}</span><span class="t">${x.title}</span><span class="m">${lineCount(x, s.roles) ? lineLabel(lineCount(x, s.roles)) : ''}</span>
            </button>`,
          )}
        </nav>
        <main>
          ${
            paused
              ? html`<div class="paused-hint">${icon(shapes.pause, 14)}<span>Pausiert · Zeile antippen für Von, Bis oder Ab hier</span></div>
                <div class="flow ${selected ? 'open' : ''}">${turns.map((t, ti) =>
                  t.map((i) => this.row(v, i, { before: ti < turnAt, here: ti === turnAt && i === t[0], inRange: inRange(i), selected: t === selected })),
                )}</div>`
              : html`<div class="past">${past.map((i, k) => this.pastItem(i, mine(i) || (i.type === 'direction' && forMe(i.text, myNames)), names, 0.35 + (0.5 * (k + 1)) / past.length))}</div>
                ${endTag(cue.turn, 'from')}${this.current(v, cue.turn.some(inRange))}${endTag(cue.turn, 'to')}
                ${this.upNext(cue, range?.to, v)}`
          }
          ${selected ? this.sheet(selected, turns.indexOf(selected) < turnAt, v) : ''}
        </main>
      </div>
      ${
        range
          ? html`<div class="repeat">${REPEAT}<span>Wiederholung · ${lineLabel(flow.slice(fromIdx, toIdx + 1).filter((i) => i.type === 'line').length)}</span>
            <button class="round" aria-label="Wiederholung aufheben" @click=${this.clearRepeat}>${CLOSE}</button></div>`
          : ''
      }
      ${this.controls()}
      ${this.settingsOpen ? html`<gu-text-settings @close=${this.closeSettings}></gu-text-settings>` : ''}`
  }

  /** Who and text of an item in the paused view: my lines before the current turn in full, from it on through the hint. */
  private said(v: View, i: ScriptItem, before: boolean) {
    if (i.type === 'direction') return html`<span class="dir ${forMe(i.text, v.myNames) ? 'me' : ''}">${i.text}</span>`
    if (i.type === 'song') return html`<span class="song-row">${NOTE}${this.songTitle(i.songId)}</span>`
    const name = v.names.get(i.role) ?? i.role
    if (!v.roles.includes(i.role)) return html`<span class="who">${name}</span><span class="said">${inline(i.text)}</span>`
    const mode = before ? 'show' : v.hint
    return html`<span class="who me">${name} · du</span>${mode === 'hide' ? HIDDEN : html`<span class="said">${inline(hintText(i.text, mode))}</span>`}`
  }

  /** One item of the paused scene view, with the `here` marker and the `Von` / `Bis` tags. */
  private row(v: View, i: ScriptItem, place: { before: boolean; here: boolean; inRange: boolean; selected: boolean }) {
    return html`${place.here ? html`<div class="here">${icon(shapes.go, 12)}<span>Hier geht es weiter</span><i></i></div>` : ''}
      ${v.ends.from === i.id ? TAG.from : ''}
      <button class="row ${place.inRange ? 'in' : ''} ${place.before && !place.selected ? 'before' : ''}" data-id=${i.id} data-keep aria-expanded=${place.selected} @click=${() => (this.selected = i.id)}>${this.said(v, i, place.before)}</button>
      ${v.ends.to === i.id ? TAG.to : ''}`
  }

  /** Sheet for the tapped turn (artboard T2): `Von`, `Bis`, `Ab hier`. */
  private sheet(t: Turn, before: boolean, v: View) {
    const isFrom = v.ends.from === t[0].id
    const isTo = v.ends.to === t.at(-1)!.id
    const more = t.length - 1
    return html`<div class="sheet" role="dialog" aria-label="Zeile: Wiederholung oder Einstieg" data-keep>
      <i class="grip"></i>
      <div class="first">${t[0].type === 'line' ? '' : html`<span class="who">${t[0].type === 'direction' ? 'Regie' : 'Lied'}</span>`}${this.said(v, t[0], before)}${more ? html`<span class="more"> (+${lineLabel(more)})</span>` : ''}</div>
      <div class="sheet-acts">
        <button aria-pressed=${isFrom} aria-label="Wiederholung von hier" @click=${() => this.setEnd('from', t[0].id)}>${REPEAT}Von</button>
        <button aria-pressed=${isTo} aria-label="Wiederholung bis hier" @click=${() => this.setEnd('to', t.at(-1)!.id)}>${REPEAT}Bis</button>
        <button class="here-btn" @click=${() => this.jump(t[0].id)}>${icon(shapes.go, 14)}Ab hier</button>
      </div>
    </div>`
  }

  private setEnd(end: 'from' | 'to', itemId: string) {
    this.selected = null
    this.dialog?.setRepeatEnd(end, itemId)
  }

  /** `Ab hier`: the cue starts again at `itemId`, default where it stands. */
  private jump(itemId?: string) {
    this.selected = null
    this.dialog?.restart(itemId)
  }

  private clearRepeat() {
    const { settings } = getContext()
    const { [this.dialog!.cue.sceneId]: _, ...rest } = settings.get().dialogRepeats
    settings.set({ dialogRepeats: rest })
    this.jump()
  }

  private pastItem(i: ScriptItem, me: boolean, names: Map<string, string>, fade: number) {
    if (i.type === 'direction') return html`<div class="dir ${me ? 'me' : ''}" style="opacity:${fade}">${i.text}</div>`
    if (i.type === 'song') return html`<div class="dir" style="opacity:${fade}">${this.songTitle(i.songId)}</div>`
    const name = names.get(i.role) ?? i.role
    return html`<div style="opacity:${fade}"><div class="who ${me ? 'me' : ''}">${me ? `${name} · du` : name}</div><div class="said">${inline(i.text)}</div></div>`
  }

  private songTitle(songId: string) {
    const song = getContext()
      .library.songs()
      .find((x) => x.id === songId)
    return song ? `Lied ${song.number} · ${song.title}` : `Lied ${songId}`
  }

  /** The current card; `marked`: its turn is in the repeat (accent left border). */
  private current(v: View, marked: boolean) {
    const d = this.dialog!
    const { cue } = d
    const first = cue.turn[0]
    if (!first) return ''
    const cls = marked ? 'current in' : 'current'
    if (first.type === 'direction')
      return html`<div class="${cls} direction ${forMe(first.text, v.myNames) ? 'me' : ''}"><span class="label">Regie</span><p>${first.text}</p>
        <div class="run">${keyed(first.id + cue.state, html`<i style="animation-duration:${CUE_DEFAULTS.directionMs}ms"></i>`)}</div></div>`
    if (first.type === 'song') {
      const { library } = getContext()
      const song = library.songs().find((x) => x.id === first.songId)
      const singers = library
        .roles()
        .filter((r) => v.roles.includes(r.id) && song?.roles.includes(r.id))
        .map((r) => r.name)
      return html`<div class="${cls} song">
        <div class="top"><span class="disc">${NOTE}</span><span><small>Jetzt kommt ein Lied${singers.length ? ` · ${singers.join(', ')} ${singers.length > 1 ? 'singen' : 'singt'} mit` : ''}</small><strong>${this.songTitle(first.songId)}</strong></span></div>
        <div class="acts">
          <button class="go" ?disabled=${!library.isReady(first.songId)} @click=${() => this.practiceSong(first.songId)}>${icon(shapes.go, 14)}Lied üben</button>
          <button @click=${() => this.send('tap')}>Weiter im Text</button>
        </div>
      </div>`
    }
    const role = first.role
    if (!v.roles.includes(role))
      return html`<div class="${cls} play">
        <div class="top"><span class="chip">${v.names.get(role) ?? role}</span>${cue.state === 'playing' ? html`<span role="img" aria-label="Wiedergabe läuft">${WAVE(44, 18)}</span>` : ''}</div>
        <div class="big">${inline(first.text)}</div>
      </div>`
    return this.myTurn(v, cls)
  }

  private myTurn(v: View, cls: string) {
    const d = this.dialog!
    const { cue } = d
    const s = getContext().settings.get()
    const lines = cue.turn.flatMap((i) => (i.type === 'line' ? [i.text] : []))
    const mode = this.revealed === cue.turn[0].id ? 'show' : v.hint
    const canReveal = lines.some((t) => hintText(t, mode) !== t)
    const live = cue.state === 'waiting' || cue.state === 'speaking'
    return html`<div class="${cls} turn">
      <div class="top"><h2>Du bist dran</h2>
        ${
          live && !d.micFailed
            ? html`<span class="status" role="status">${cue.state === 'speaking' ? html`${WAVE(34, 16)}du sprichst` : html`${MIC}hört zu`}</span>`
            : ''
        }
      </div>
      ${lines.map((t) => (mode === 'hide' ? HIDDEN : html`<div class="big">${inline(hintText(t, mode))}</div>`))}
      <div class="acts">
        ${canReveal ? html`<button @click=${() => (this.revealed = cue.turn[0].id)}>${EYE}Aufdecken</button>` : ''}
        <button ?disabled=${!live} @click=${() => this.send('prompt')}>${SPEAKER}Vorsprechen</button>
      </div>
      ${
        live && !d.micFailed
          ? html`<div class="level"><div class="meter" role="img" aria-label="Mikrofonpegel"><i style="width:${Math.min(100, d.level() * 300)}%"></i></div>
            <span>weiter nach ${oneDecimalDe(s.dialog.silenceMs / 1000)} s Stille</span></div>`
          : ''
      }
    </div>`
  }

  /** While playing: `Gleich du` when the next turn is mine, `dann wieder von vorn` when it is the repeat's last turn. */
  private upNext(cue: Cue, rangeTo: string | undefined, v: View) {
    const { next } = cue
    if (cue.state !== 'playing' || !next[0] || !isMine(next[0], v.roles)) return ''
    const wraps = next.at(-1)!.id === rangeTo
    const who = [...new Set(next.map((i) => (i.type === 'line' ? (v.names.get(i.role) ?? i.role) : '')))].join(', ')
    return html`<div class="next">${MIC}<b>Gleich du · ${who}, ${lineLabel(next.length)}${wraps ? ' · dann wieder von vorn' : ''}</b><span>Mikrofon noch aus</span></div>`
  }

  private controls() {
    const { cue } = this.dialog!
    const rate = getContext().settings.get().dialog.rate
    const speed = html`<button class="round rate" aria-label="Sprechtempo der anderen ${oneDecimalDe(rate)}-fach" @click=${this.openSettings}>${oneDecimalDe(rate)}×</button>`
    const paused = cue.state === 'paused'
    const mine = this.mine()
    const first = cue.turn[0]
    const speaker =
      first?.type === 'line'
        ? (getContext()
            .library.roles()
            .find((r) => r.id === first.role)?.name ?? first.role)
        : ''
    // one pause/play button in every state, so pressing it keeps the focus on it
    return html`<div class="controls">
      ${paused ? html`<span class="spacer"></span>` : html`<button class="round" aria-label="Zurück zum vorigen Eintrag" @click=${() => this.send('back')}>${PREV}</button>`}
      ${mine ? html`<button class="weiter" @click=${() => this.send('tap')}>Weiter${NEXT}</button>` : ''}
      ${
        cue.state === 'playing'
          ? html`<button class="pill" aria-label="Rest von ${speaker} überspringen" @click=${() => this.send('skip')}>${SKIP}Überspringen</button>`
          : ''
      }
      <button class="round ${mine ? '' : 'main'}" aria-label=${paused ? 'Weiter abspielen' : 'Pause'} @click=${() => this.send(paused ? 'resume' : 'pause')}>${paused ? PLAY : mine ? PAUSE_S : PAUSE}</button>
      ${mine ? '' : speed}
    </div>`
  }
}

/** `{n} Zeilen`, one `Zeile`. */
export const lineLabel = (n: number) => (n === 1 ? '1 Zeile' : `${n} Zeilen`)

/** Item ids of the repeat's ends the actor set; unset ends stay undefined. */
type RepeatEnds = { from?: string; to?: string }

/** Per-render data the rows, sheet and card share. */
interface View {
  names: Map<string, string>
  roles: RoleId[]
  myNames: string[]
  hint: DialogSettings['hint']
  ends: RepeatEnds
}

/** My line hidden as bars, in the card and in the paused view. */
const HIDDEN = html`<span class="hidden" role="img" aria-label="Zeile verdeckt"><i></i><i></i></span>`

/** Tags at the set ends of the repeat. */
const TAG = { from: html`<span class="tag">Von</span>`, to: html`<span class="tag">Bis</span>` }

customElements.define('gu-run', GuRun)
