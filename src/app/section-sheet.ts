import { css, html, LitElement } from 'lit'
import type { RoleId, Section, Song } from '../core/content'
import { barAt, clock, sectionWords } from './repeat'
import { Modal, sheetStyles } from './sheet'

/**
 * Section list behind the `Abschnitt` chip: one row per section, short ones as easy to hit as long ones.
 * Fires `pick` (detail: the section) and `close`.
 */
export class GuSectionSheet extends LitElement {
  static properties = {
    song: { attribute: false },
    roles: { attribute: false, hasChanged: (a?: RoleId[], b?: RoleId[]) => String(a) !== String(b) },
    active: { attribute: false },
    here: { attribute: false },
  }
  static styles = [
    sheetStyles,
    css`
    .head { display: flex; justify-content: space-between; align-items: center; gap: 12px; margin: 4px 0 14px; }
    .head h2 { margin: 0; }
    .head button { width: 44px; padding: 0; border: 0; border-radius: 22px; background: var(--bg); font-size: 18px; }
    ul { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 6px; }
    li button { width: 100%; min-height: 52px; display: flex; align-items: center; justify-content: space-between; gap: 12px; text-align: left; background: var(--bg); border-color: var(--bg); }
    .txt { flex: 1; min-width: 0; display: flex; flex-direction: column; padding: 6px 0; }
    .name, .words { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .name { font-weight: 700; }
    .words { font-size: 13px; font-style: italic; color: var(--muted); }
    button[aria-pressed='true'] .words { color: var(--ink); }
    .at { flex: none; font-size: 13px; color: var(--muted); }
    button[aria-pressed='true'] .at { color: var(--ink); }
  `,
  ]

  declare song: Song
  /** My roles: the words come from their part where they sing. */
  declare roles: RoleId[]
  /** Section of the running Abschnitt repeat, if any. */
  declare active: Section | null
  /** Section holding the heard time (or the next one): focused when there is no active one. */
  declare here: Section | null
  readonly modal = new Modal(this, () => this.close())

  constructor() {
    super()
    this.roles = []
    this.active = null
    this.here = null
  }

  firstUpdated() {
    const start = (this.active ?? this.here)?.start
    this.renderRoot.querySelector<HTMLElement>(`button[data-start="${start}"]`)?.focus()
  }

  private close() {
    this.dispatchEvent(new Event('close'))
  }

  render() {
    return html`<dialog class="backdrop" aria-labelledby="t">
      <div class="sheet">
        <div class="head"><h2 id="t">Abschnitt wählen</h2><button aria-label="Schließen" @click=${this.close}>✕</button></div>
        <ul>
          ${this.song.sections.map(
            (s) => html`<li><button data-start=${s.start} aria-pressed=${this.active?.start === s.start}
              @click=${() => this.dispatchEvent(new CustomEvent('pick', { detail: s }))}>
              <span class="txt"><span class="name">${s.name}</span><span class="words">${sectionWords(this.song, this.roles, s)}</span></span>
              <span class="at">${clock(s.start)}–${clock(s.end)} · Takt ${barAt(this.song.bars, s.start)}–${barAt(this.song.bars, s.end - 0.01)}</span>
            </button></li>`,
          )}
        </ul>
      </div>
    </dialog>`
  }
}

customElements.define('gu-section-sheet', GuSectionSheet)
