/**
 * Runtime JSX factory (`@jsx gea.h`). Used by the runtime-only-jsx example
 * which inlines Babel-compiled JSX without the gea compiler plugin.
 *
 * Returns an HTML string. Components' `template()` returning strings composes
 * with gea's Component.render (which parses the returned string into DOM). A
 * .join('') over an array of h() results works as expected (string concat),
 * enabling patterns like `items.map(it => <li>...</li>).join('')`.
 */
import { styleProp, styleValue } from './runtime/style-value'

const GEA_FRAGMENT_HTML_PREFIX = '<!--gea-fragment-->'
const fragmentHtmlValues = new Set<string>()
const generatedHtmlValues = new Set<string>()

export function createFragmentHTML(html: string): string {
  const value = GEA_FRAGMENT_HTML_PREFIX + html
  fragmentHtmlValues.add(value)
  return value
}

export function isFragmentHTML(value: string): boolean {
  return fragmentHtmlValues.has(value)
}

/** Marks HTML emitted by Gea's own runtime JSX factory for safe composition. */
export function markGeneratedHTML(html: string): string {
  generatedHtmlValues.add(html)
  return html
}

export function isGeneratedHTML(value: string): boolean {
  return generatedHtmlValues.has(value)
}

type Props = Record<string, any> | null

const _VOID_ELS = new Set([
  'area',
  'base',
  'br',
  'col',
  'embed',
  'hr',
  'img',
  'input',
  'link',
  'meta',
  'source',
  'track',
  'wbr',
])

function _escapeAttr(v: string): string {
  return String(v).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;')
}
function _escapeText(v: string): string {
  return String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

export function h(tag: any, props: Props, ...rest: any[]): string {
  const children = rest.flat(Infinity)
  // Component class: instantiate and stringify via toString (returns HTML).
  if (typeof tag === 'function') {
    const inst = new tag(props || {})
    return markGeneratedHTML(String(inst))
  }
  let html = '<' + tag
  if (props) {
    for (const k in props) {
      const v = props[k]
      if (v == null || v === false) continue
      if (k === 'children' || k === 'key' || k === 'ref') continue
      const name = k === 'className' ? 'class' : k === 'htmlFor' ? 'for' : k
      if (k === 'style' && typeof v === 'object') {
        // Skip empty entries like the compiled style bindings do.
        const style = Object.keys(v)
          .filter((sk) => v[sk] != null && v[sk] !== false)
          .map((sk) => {
            const prop = styleProp(sk)
            return `${prop}:${styleValue(prop, v[sk])}`
          })
          .join(';')
        if (style) html += ` style="${_escapeAttr(style)}"`
      } else if (typeof v === 'function') {
        // Event handlers have no HTML representation — skip (caller should
        // use the compiler path or wire events separately).
        continue
      } else if (v === true) {
        html += ` ${name}`
      } else {
        html += ` ${name}="${_escapeAttr(String(v))}"`
      }
    }
  }
  if (_VOID_ELS.has(tag)) return markGeneratedHTML(html + ' />')
  html += '>'
  for (const c of children) {
    if (c == null || c === false || c === true) continue
    if (typeof c === 'string') {
      if (c.startsWith(GEA_FRAGMENT_HTML_PREFIX)) {
        html += isFragmentHTML(c) ? c.slice(GEA_FRAGMENT_HTML_PREFIX.length) : _escapeText(c)
      } else html += c.startsWith('<') ? c : _escapeText(c)
    }
    else if (typeof c === 'number') html += String(c)
    else if (c && typeof (c as any).nodeType === 'number') html += (c as HTMLElement).outerHTML
    else html += String(c)
  }
  html += `</${tag}>`
  return markGeneratedHTML(html)
}
