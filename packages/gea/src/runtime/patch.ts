/**
 * patch(node, kind, prev, next, extra?) — shared write-if-different DOM core.
 *
 * Used by reactive-text / reactive-attr / reactive-bool. Writes only when
 * `next !== prev`; returns the new `prev` value so callers can track it as a
 * closure local between invocations. An object is written every time: an
 * array that was pushed to is the same array and shows another text.
 */
import { attrText } from './attr-value'

export type PatchKind = 'text' | 'attr' | 'bool'

/**
 * What a value shows as a child: `null`, `undefined`, `true` and `false`
 * show nothing, so `cond && 'text'` shows nothing while `cond` is false.
 */
export function textOf(value: unknown): string {
  return value == null || value === true || value === false ? '' : String(value)
}

/**
 * An element whose last inline declaration was taken away keeps an empty
 * `style` attribute. A page rendered afresh from the same state has none.
 * It is here and not in `style-value`, which a native build replaces with a
 * module of its own.
 */
export function dropEmptyStyle(el: Element): void {
  if (el.getAttribute('style') === '') el.removeAttribute('style')
}

/** True when `next` is what was written last. An object is written every time. */
function unchanged(prev: unknown, next: unknown): boolean {
  return next === prev && (next === null || typeof next !== 'object')
}

/** Each kind of write is a function of its own: a build carries the ones its page has. */
export function patchText(node: Node, prev: unknown, next: unknown): unknown {
  if (unchanged(prev, next)) return prev
  // On a text or a comment this writes what the node holds, as `nodeValue` does.
  node.textContent = textOf(next)
  return next
}

export function patchAttr(el: Element, prev: unknown, next: unknown, name: string): unknown {
  if (unchanged(prev, next)) return prev
  const text = attrText(name, next)
  if (text === null) el.removeAttribute(name)
  else el.setAttribute(name, text)
  return next
}

export function patchBool(el: Element, prev: unknown, next: unknown, name: string): unknown {
  if (unchanged(prev, next)) return prev
  el.toggleAttribute(name, !!next)
  return next
}

export function patch(node: Node, kind: PatchKind, prev: unknown, next: unknown, extra?: string): unknown {
  return kind === 'text'
    ? patchText(node, prev, next)
    : (kind === 'attr' ? patchAttr : patchBool)(node as Element, prev, next, extra!)
}
