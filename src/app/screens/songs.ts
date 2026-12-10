import { css, html, LitElement } from 'lit'
import type { Mode } from '../../core/audio-engine'
import type { RoleId } from '../../core/content'
import type { DownloadProgress } from '../../core/library'
import { getContext } from '../context'
import { topHeader, topStyles } from './roles'

const MB = 1_000_000
const MODES: [Mode, string, string][] = [
  ['all', 'Alle Stimmen', 'Alle Stimmen sind zu hören.'],
  ['others', 'Nur für andere', 'Meine Rolle ist stumm, die anderen Stimmen sind zu hören.'],
  ['backing', 'Nur Playback', 'Nur die Begleitung, keine Stimmen.'],
]

/** Role and song selection. */
export class GuSongs extends LitElement {
  static styles = [
    topStyles,
    css`
    :host { display: block; min-height: 100vh; background: var(--bg); color: var(--text); font-family: var(--font-body); }
    main { max-width: 720px; margin: 0 auto; padding: 24px 20px 32px; box-sizing: border-box; display: flex; flex-direction: column; gap: 14px; }
    h1 { margin: 0; font-family: var(--font-display); font-size: 22px; font-weight: 600; }
    button { font: inherit; color: inherit; cursor: pointer; }
    .progress { background: var(--surface); border-radius: 12px; padding: 10px 14px; font-size: 13px; color: var(--muted); }
    .retry { background: none; border: 0; padding: 0; color: var(--accent); font-weight: 700; text-decoration: underline; } /* inline in the sentence, like a link */
    .bar { height: 6px; border-radius: 3px; background: var(--line); margin-top: 8px; overflow: hidden; }
    .bar > i { display: block; height: 100%; background: var(--accent); }
    .listhead { display: flex; align-items: baseline; justify-content: space-between; margin-top: 4px; }
    .legend { display: flex; align-items: center; gap: 6px; font-size: 12px; color: var(--muted); }
    ul { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 8px; }
    li { background: var(--surface); border-radius: 16px; border: 2px solid transparent; }
    li.open { border-color: var(--accent); }
    li.muted { opacity: 0.8; }
    .row { display: flex; align-items: center; gap: 14px; width: 100%; min-height: 64px; padding: 10px 14px; background: transparent; border: 0; text-align: left; box-sizing: border-box; }
    .num { width: 36px; height: 36px; border-radius: 18px; background: var(--bg); display: flex; align-items: center; justify-content: center; font-weight: 700; font-size: 14px; flex: none; }
    .open .num { background: var(--accent); color: var(--ink); }
    .txt { flex: 1; min-width: 0; }
    .title { display: block; font-size: 15px; font-weight: 700; }
    .roles { display: block; font-size: 12px; color: var(--muted); margin-top: 2px; }
    .dot { width: 8px; height: 8px; border-radius: 4px; background: var(--accent); flex: none; display: inline-block; }
    .badge { font-size: 13px; font-weight: 700; color: var(--accent); flex: none; }
    .panel { padding: 0 12px 12px; display: flex; flex-direction: column; gap: 6px; }
    .vt { font-size: 12px; color: var(--muted); padding: 0 4px; }
    .mode { display: flex; flex-direction: column; gap: 2px; min-height: 44px; padding: 10px 12px; border-radius: 12px; border: 2px solid var(--line); background: var(--bg); }
    .mode.on { border-color: var(--accent); }
    .mode label { font-size: 14px; font-weight: 700; display: flex; gap: 10px; align-items: center; cursor: pointer; }
    .mode small { font-size: 12px; line-height: 1.4; color: var(--muted); padding-left: 30px; }
    .start { height: 52px; border-radius: 26px; border: 0; background: var(--accent); color: var(--ink); font-size: 15px; font-weight: 700; margin-top: 6px; }
  `,
  ]
  static properties = {
    selected: { state: true },
    badges: { state: true },
    progress: { state: true },
    open: { state: true },
    mode: { state: true },
  }

  declare selected: RoleId[]
  declare badges: Record<string, number | null>
  declare progress: DownloadProgress | null
  declare open: string | null
  declare mode: Mode

  constructor() {
    super()
    const s = getContext().settings.get()
    this.selected = s.roles
    this.mode = s.mode
    this.badges = {}
    this.progress = null
    this.open = null
  }

  connectedCallback() {
    super.connectedCallback()
    getContext().library.onProgress((p) => {
      this.progress = p
    })
    void this.loadBadges()
  }

  private async loadBadges() {
    const { library, history } = getContext()
    const sel = this.selected
    const entries = await Promise.all(library.songs().map(async (s) => [s.id, await history.badge(s.id, sel)] as const))
    if (sel === this.selected) this.badges = Object.fromEntries(entries)
  }

  private onRoles(e: CustomEvent<RoleId[]>) {
    this.selected = e.detail
    void this.loadBadges()
  }

  private start(id: string) {
    const ctx = getContext()
    ctx.settings.set({ mode: this.mode })
    ctx.route(`#/practice/${id}`)
  }

  render() {
    const { library, openSettings } = getContext()
    const names = new Map(library.roles().map((r) => [r.id, r.name]))
    const p = this.progress
    const showProgress = p && (!p.done || p.error)
    const pct = p?.totalBytes ? (100 * p.doneBytes) / p.totalBytes : 0
    return html`<main>
      ${topHeader(() => openSettings())}
      ${
        showProgress
          ? html`<div class="progress">${
              p.error
                ? html`<span role="alert">Download unterbrochen.</span> <button class="retry" @click=${() => void library.sync()}>Weiterladen</button>`
                : `Lädt … ${Math.round(p.doneBytes / MB)} von ${Math.round(p.totalBytes / MB)} MB`
            }
            <div class="bar" role="progressbar" aria-label="Download" aria-valuemin="0" aria-valuemax="100" aria-valuenow=${Math.round(pct)}><i style="width:${pct}%"></i></div></div>`
          : ''
      }
      <gu-roles @change=${this.onRoles}></gu-roles>
      <gu-mode-tabs active="songs"></gu-mode-tabs>
      <div class="listhead"><h1>Lied zum Üben</h1><span class="legend"><span class="dot"></span>deine Rolle singt mit</span></div>
      <ul>${library.songs().map((s) => this.song(s, names))}</ul>
    </main>`
  }

  private song(s: ReturnType<ReturnType<typeof getContext>['library']['songs']>[number], names: Map<string, string>) {
    const ready = getContext().library.isReady(s.id)
    const open = ready && this.open === s.id
    const mine = s.roles.some((r) => this.selected.includes(r))
    const badge = this.badges[s.id]
    return html`<li class="${open ? 'open' : ''} ${ready ? '' : 'muted'}">
      <button class="row" data-song=${s.id} aria-expanded=${open} aria-disabled=${!ready} @click=${() => {
        if (ready) this.open = open ? null : s.id
      }}>
        <span class="num">${s.number}</span>
        <span class="txt"><span class="title">${s.title}</span><span class="roles">${ready ? s.roles.map((r) => names.get(r) ?? r).join(' · ') : 'wird geladen'}</span></span>
        ${badge != null ? html`<span class="badge" role="img" aria-label="zuletzt ${badge} % getroffen">${badge} %</span>` : ''}
        ${mine ? html`<span class="dot" role="img" aria-label="deine Rolle singt mit"></span>` : ''}
      </button>
      ${
        open
          ? html`<div class="panel" role="radiogroup" aria-labelledby="vt">
            <span class="vt" id="vt">Voicetrack</span>
            ${MODES.map(
              ([m, title, desc]) => html`<div class="mode ${this.mode === m ? 'on' : ''}">
              <label><input type="radio" name="mode" .checked=${this.mode === m} @change=${() => {
                this.mode = m
              }} />${title}</label>
              <small>${desc}</small></div>`,
            )}
            <button class="start" @click=${() => this.start(s.id)}>Üben starten</button>
          </div>`
          : ''
      }
    </li>`
  }
}

customElements.define('gu-songs', GuSongs)
