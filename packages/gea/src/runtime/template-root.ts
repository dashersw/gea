/** Called once per compiled HTML template on first use. The caller caches
 * the inert root and clones it for each component or list entry. */
export function parseTemplateRoot(html: string): Node {
  const template = document.createElement('template')
  template.innerHTML = html
  return template.content.firstChild!
}
