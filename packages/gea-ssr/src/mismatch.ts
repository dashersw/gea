export interface MismatchResult {
  server: string
  client: string
}

type FormControl = HTMLInputElement | HTMLTextAreaElement | HTMLOptionElement

const FORM_CONTROLS = 'input,textarea,option'

/** Write `source`'s current state into `target`'s markup. A value set through
 * the DOM (`input.value = x`, `select.value = x`) lives outside the browser's
 * attributes, while the server's DOM writes it into them. */
function reflectControl(source: FormControl, target: Element): void {
  if (source.localName === 'textarea') target.textContent = source.value
  else if (source.localName === 'option') target.toggleAttribute('selected', (source as HTMLOptionElement).selected)
  else if (source.value) target.setAttribute('value', source.value)
  else target.removeAttribute('value')
}

/** `element`'s markup with the current state of every form control written in. */
function liveHtml(element: Element): string {
  const copy = element.cloneNode(true) as Element
  const controls = copy.querySelectorAll(FORM_CONTROLS)
  element.querySelectorAll<FormControl>(FORM_CONTROLS).forEach((control, i) => reflectControl(control, controls[i]))
  return copy.innerHTML
}

/** Parse `html` into one spelling per meaning. The server's DOM and the browser
 * serialize the same attributes in different orders, write the same inline
 * style with different spacing and keep a form control's value in different
 * places. */
function normalize(html: string, streamed: readonly string[]): DocumentFragment {
  const template = document.createElement('template')
  template.innerHTML = html.replace(/\s+/g, ' ').replace(/>\s+</g, '><').trim()
  const content = template.content
  // Streamed content is the same nodes before and after the client mounts.
  // Only where it sits can differ, and that is the placeholder.
  for (const id of streamed) content.getElementById(id)?.replaceChildren()
  for (const el of content.querySelectorAll<HTMLElement>(`[class],[style],${FORM_CONTROLS}`)) {
    for (const name of ['class', 'style']) {
      if (!el.hasAttribute(name)) continue
      const value = name === 'class' ? el.getAttribute(name)!.trim() : (el.style?.cssText ?? el.getAttribute(name)!)
      if (value) el.setAttribute(name, value)
      else el.removeAttribute(name)
    }
    if (el.matches(FORM_CONTROLS)) reflectControl(el as FormControl, el)
  }
  return content
}

/**
 * Compare the server's markup with what the client mounted. Pass the mounted
 * element itself as `client` so values the client set through the DOM count,
 * and the ids of placeholders that hold streamed content as `streamed`.
 */
export function detectHydrationMismatch(
  element: { innerHTML: string },
  client: string | Element,
  streamed: readonly string[] = [],
): MismatchResult | null {
  const serverHtml = element.innerHTML
  const clientHtml = typeof client === 'string' ? client : client.innerHTML
  // Only parse when the two snapshots actually differ.
  if (serverHtml === clientHtml) return null
  const mounted = typeof client === 'string' ? client : liveHtml(client)
  if (normalize(serverHtml, streamed).isEqualNode(normalize(mounted, streamed))) return null
  return { server: serverHtml, client: clientHtml }
}
