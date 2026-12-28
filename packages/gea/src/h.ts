/**
 * Runtime JSX factory (`@jsx gea.h`). Used by the runtime-only-jsx example
 * which inlines Babel-compiled JSX without the gea compiler plugin.
 *
 * Returns an HTML string. Components' `template()` returning strings composes
 * with gea's Component.render (which parses the returned string into DOM). A
 * .join('') over an array of h() results works as expected (string concat),
 * enabling patterns like `items.map(it => <li>...</li>).join('')`.
 */
import { keysOf } from './runtime/store-helpers'
import { styleProp, styleValue } from './runtime/style-value'
import { escapeChars } from './xss'

type Props = Record<string, any> | null

const _VOID_ELS = /^(area|base|br|col|embed|hr|img|input|link|meta|source|track|wbr)$/

export function h(tag: any, props: Props, ...rest: any[]): string {
  const children = rest.flat(Infinity)
  // Component class: instantiate and stringify via toString (returns HTML).
  if (typeof tag === 'function') {
    const inst = new tag(props || {})
    return String(inst)
  }
  let html = '<' + tag
  if (props) {
    for (const k in props) {
      const v = props[k]
      if (v == null || v === false || k === 'children' || k === 'key' || k === 'ref') continue
      // Event handlers have no HTML representation — skip (caller should
      // use the compiler path or wire events separately).
      if (typeof v === 'function') continue
      let text = v
      if (k === 'style' && typeof v === 'object') {
        // Skip empty entries like the compiled style bindings do.
        text = keysOf(v)
          .filter((sk) => v[sk] != null && v[sk] !== false)
          .map((sk) => {
            const prop = styleProp(sk)
            return `${prop}:${styleValue(prop, v[sk])}`
          })
          .join(';')
        if (!text) continue
      }
      html += ' ' + (k === 'className' ? 'class' : k === 'htmlFor' ? 'for' : k)
      if (v !== true) html += `="${escapeChars(String(text), /[&"<]/g)}"`
    }
  }
  if (_VOID_ELS.test(tag)) return html + ' />'
  html += '>'
  for (const c of children) {
    if (c == null || c === false || c === true) continue
    if (typeof c === 'string') html += c.startsWith('<') ? c : escapeChars(c, /[&<>]/g)
    else html += typeof c.nodeType === 'number' ? (c as HTMLElement).outerHTML : String(c)
  }
  return html + `</${tag}>`
}
