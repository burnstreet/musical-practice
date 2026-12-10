import { html, LitElement } from 'lit'
import { expect, it } from 'vitest'
import { Modal } from '../src/app/sheet'

class TestSheet extends LitElement {
  dismissed = 0
  readonly modal = new Modal(this, () => this.dismissed++)
  render() {
    return html`<dialog class="backdrop"><div class="sheet"><button>Ok</button></div></dialog>`
  }
}
customElements.define('test-sheet', TestSheet)

it('opens modal; Escape, a tap beside the sheet and a platform close dismiss; focus goes back to the opener', async () => {
  document.body.innerHTML = '<button id="opener">Einstellungen</button>'
  const opener = document.getElementById('opener')!
  opener.focus()
  const el = document.createElement('test-sheet') as TestSheet
  document.body.append(el)
  await el.updateComplete
  const d = el.shadowRoot!.querySelector('dialog')!
  expect(d.open).toBe(true)

  const cancel = new Event('cancel', { cancelable: true })
  d.dispatchEvent(cancel)
  expect(cancel.defaultPrevented).toBe(true) // the host decides, the dialog stays until it leaves
  d.click() // the backdrop
  el.shadowRoot!.querySelector('button')!.click() // inside: no dismiss
  d.dispatchEvent(new Event('close'))
  expect(el.dismissed).toBe(3)

  el.remove()
  expect(document.activeElement).toBe(opener)
})
