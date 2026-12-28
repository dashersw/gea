/**
 * What a value shows as in an attribute.
 *
 * `null` and `undefined` take the attribute away. So does `false`:
 * `href={store.on && store.url}` gives no link while `store.on` is false, not
 * a link to "false". The exceptions are the attributes where `false` is a
 * value of its own: `aria-*` and `data-*`, and the ones listed below.
 *
 * `true` is written as the word, except on an attribute that is either
 * present without a value or holds a text: `download` saves under the name
 * the link has, `download="report.pdf"` under that one.
 *
 * The compiler decides the same for the attribute writes it inlines, with
 * lists of its own (`generator-attrs.ts`). A test keeps them equal.
 */
export const KEEPS_FALSE: ReadonlySet<string> = new Set([
  'contenteditable',
  'draggable',
  'spellcheck',
  'writingsuggestions',
  'value',
  // SVG
  'autoreverse',
  'externalresourcesrequired',
  'focusable',
  'preservealpha',
])

export const EMPTY_FOR_TRUE: ReadonlySet<string> = new Set(['download', 'capture'])

function keepsFalse(name: string): boolean {
  const lower = name.toLowerCase()
  return lower.startsWith('aria-') || lower.startsWith('data-') || KEEPS_FALSE.has(lower)
}

/** The text of the attribute `name` for `value`, or null when it has none. */
export function attrText(name: string, value: unknown): string | null {
  if (value == null) return null
  if (value === false) return keepsFalse(name) ? 'false' : null
  if (value === true && EMPTY_FOR_TRUE.has(name.toLowerCase())) return ''
  return String(value)
}
