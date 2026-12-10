const BASE_TITLE = document.title

/** The deepest focused element, through open shadow roots. */
export function deepActive(): HTMLElement | null {
  let a = document.activeElement
  while (a?.shadowRoot?.activeElement) a = a.shadowRoot.activeElement
  return a as HTMLElement | null
}

/** A new screen is up: its first heading becomes the page title and takes the focus, so a screen reader hears the change. */
export function announceScreen(root: ParentNode | null | undefined) {
  const h = root?.querySelector<HTMLElement>('h1, h2')
  const text = h?.textContent?.trim()
  document.title = text ? `${text} · ${BASE_TITLE}` : BASE_TITLE
  if (!h) return
  h.tabIndex = -1
  h.focus({ preventScroll: true })
}
