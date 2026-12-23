export interface MismatchResult {
  server: string
  client: string
}

function normalize(html: string): DocumentFragment {
  const template = document.createElement('template')
  template.innerHTML = html.replace(/\s+/g, ' ').replace(/>\s+</g, '><').trim()
  for (const el of template.content.querySelectorAll('[class]')) {
    el.setAttribute('class', el.getAttribute('class')!.trim())
  }
  return template.content
}

export function detectHydrationMismatch(element: { innerHTML: string }, clientHtml: string): MismatchResult | null {
  const serverHtml = element.innerHTML
  // LinkeDOM and the browser can serialize the same attributes in different
  // orders. Only parse when the two snapshots actually differ.
  if (serverHtml === clientHtml || normalize(serverHtml).isEqualNode(normalize(clientHtml))) return null
  return { server: serverHtml, client: clientHtml }
}
