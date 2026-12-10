import { css, html, LitElement } from 'lit'
import { buildLabel } from '../build'
import { type AppContext, type Route, type ShellDeps, setContext } from './context'
import { announceScreen } from './focus'
import { settings } from './settings'
import { sheetStyles } from './sheet'
import './settings-sheet'
import './headphone-sheet'
import { leaveSession } from './screens/practice'
import './screens/results'
import './screens/start'
import './screens/songs'
import './screens/text'
import './screens/run'

/** Guarded target for a hash; rules in specs/shell.spec.md. */
export function guard(ctx: AppContext, hash: string): Route {
  if (ctx.vault.state() !== 'unlocked') return '#/start'
  if (hash === '#/songs') return hash
  if (/^#\/text(\/|$)/.test(hash)) {
    if (!ctx.library.hasScript()) return '#/songs'
    return hash === '#/text' || ctx.library.scriptReady() ? (hash as Route) : '#/text'
  }
  const m = hash.match(/^#\/(practice|results)\/(.+)$/)
  if (!m) return settings.get().tab === 'text' && ctx.library.hasScript() ? '#/text' : '#/songs'
  if (!ctx.library.isReady(m[2])) return '#/songs'
  return m[1] === 'results' && ctx.live?.songId !== m[2] ? `#/practice/${m[2]}` : (hash as Route)
}

export class GuApp extends LitElement {
  /** Set before the element connects: main.ts with the real modules, tests with fakes. */
  static deps: ShellDeps | null = null
  static styles = [
    sheetStyles,
    css`
    :host { display: block; min-height: 100vh; background: var(--bg); color: var(--text); font-family: var(--font-body); }
    .hint { margin: 16px; padding: 16px; border-radius: 16px; background: var(--surface); border: 1px solid var(--line); }
    .hint p { color: var(--text); margin: 0 0 12px; }
    .toast { position: fixed; left: 50%; top: calc(12px + env(safe-area-inset-top)); transform: translateX(-50%); padding: 12px 20px; border-radius: 999px; background: var(--accent); color: var(--ink); font-weight: 700; z-index: 20; text-align: center; }
    .toast small { display: block; font-size: 11px; font-weight: 400; margin-top: 2px; }
  `,
  ]
  static properties = { hash: { state: true }, toast: { state: true }, settingsOpen: { state: true }, headphoneDone: { state: true } }

  declare hash: string
  declare toast: string
  declare settingsOpen: boolean
  /** Set while the headphone sheet is up; resolves the pending ensureHeadphoneSheet. */
  declare headphoneDone: (() => void) | null
  ctx!: AppContext
  /** Resolves when boot (manifest, vault init, first route) is done. */
  ready!: Promise<void>

  constructor() {
    super()
    this.hash = ''
    this.toast = ''
    this.settingsOpen = false
    this.headphoneDone = null
  }

  connectedCallback() {
    super.connectedCallback()
    const deps = GuApp.deps
    if (!deps) throw new Error('GuApp.deps not set')
    this.ctx = {
      ...deps,
      settings,
      live: null,
      returnTo: null,
      autoplay: false,
      route: (to) => {
        location.hash = to
      },
      openSettings: () => {
        this.settingsOpen = true
      },
      ensureHeadphoneSheet: () =>
        settings.get().headphoneSheetSeen
          ? Promise.resolve()
          : new Promise<void>((r) => {
              this.headphoneDone = r
            }),
    }
    setContext(this.ctx)
    window.addEventListener('hashchange', this.onHash)
    this.ready = this.boot()
  }

  disconnectedCallback() {
    super.disconnectedCallback()
    window.removeEventListener('hashchange', this.onHash)
  }

  private async boot() {
    const { vault, library } = this.ctx
    if ((await vault.init(await library.fetchManifest())) === 'unlocked') {
      await library.fetchManifest() // reload the library now that decrypt works
      void library.sync()
    }
    this.onHash()
    if (await this.ctx.sw.activateWaiting()) {
      this.toast = 'Neue Version geladen'
      setTimeout(() => (this.toast = ''), 4000)
    }
  }

  private onHeadphone = (e: CustomEvent<{ dontShow: boolean }>) => {
    if (e.detail.dontShow) settings.set({ headphoneSheetSeen: true })
    this.headphoneDone?.()
    this.headphoneDone = null
  }

  private onHash = () => {
    const to = guard(this.ctx, location.hash)
    if (to !== location.hash) history.replaceState(null, '', to)
    if (!/^#\/(practice|results)\//.test(to)) {
      leaveSession(this.ctx) // clears live
      if (to !== this.ctx.returnTo) this.ctx.returnTo = null
    }
    this.hash = to
  }

  async updated(changed: Map<string, unknown>) {
    if (!changed.get('hash')) return // the first route, or no route change
    const el = this.renderRoot.querySelector<LitElement>('gu-start, gu-songs, gu-text, gu-run, gu-practice, gu-results')
    await el?.updateComplete
    announceScreen(el?.shadowRoot) // practice announces itself once its song is loaded
  }

  render() {
    const hint = this.hash === '#/songs' && !settings.get().installHintSeen && this.ctx.isIosSafariTab()
    return html`${
      hint
        ? html`<aside class="hint">
            <p>Zum Startbildschirm hinzufügen, damit die Lieder gespeichert bleiben: Teilen-Symbol, dann „Zum Home-Bildschirm“.</p>
            <button @click=${() => {
              settings.set({ installHintSeen: true })
              this.requestUpdate()
            }}>Verstanden</button>
          </aside>`
        : ''
    }
      ${this.screen()}
      ${this.settingsOpen ? html`<gu-settings-sheet @close=${() => (this.settingsOpen = false)}></gu-settings-sheet>` : ''}
      ${this.headphoneDone ? html`<gu-headphone-sheet @done=${this.onHeadphone}></gu-headphone-sheet>` : ''}
      ${this.toast ? html`<div class="toast" role="status">${this.toast}<small>${buildLabel()}</small></div>` : ''}`
  }

  private screen() {
    const [, screen, id] = this.hash.match(/^#\/(\w+)\/?(.*)$/) ?? []
    switch (screen) {
      case 'start':
        return html`<gu-start></gu-start>`
      case 'songs':
        return html`<gu-songs></gu-songs>`
      case 'text': {
        if (!id) return html`<gu-text></gu-text>`
        const [sceneId, itemId = ''] = id.split('/')
        return html`<gu-run .sceneId=${sceneId} .itemId=${itemId}></gu-run>`
      }
      case 'practice':
        return html`<gu-practice .songId=${id}></gu-practice>`
      case 'results':
        return html`<gu-results .songId=${id}></gu-results>`
    }
  }
}

customElements.define('gu-app', GuApp)
