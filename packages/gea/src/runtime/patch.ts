/**
 * patch(node, kind, prev, next, extra?) — shared write-if-different DOM core.
 *
 * Used by reactive-text / reactive-attr / reactive-bool. Writes only when
 * `next !== prev`; returns the new `prev` value so callers can track it as a
 * closure local between invocations.
 */

export type PatchKind = 'text' | 'attr' | 'bool'

export function patch(node: Node, kind: PatchKind, prev: unknown, next: unknown, extra?: string): unknown {
  if (next === prev) return prev
  if (kind === 'text') {
    // Booleans render nothing, so `{cond && 'text'}` is empty when `cond` is false.
    const text = next == null || typeof next === 'boolean' ? '' : String(next)
    // Use nodeValue on Text/Comment nodes, textContent on Elements/Fragments.
    if (node.nodeType === 3 /* TEXT */ || node.nodeType === 8 /* COMMENT */) {
      node.nodeValue = text
    } else {
      node.textContent = text
    }
    return next
  }
  if (kind === 'attr') {
    const el = node as Element
    if (next == null) el.removeAttribute(extra!)
    else el.setAttribute(extra!, String(next))
    return next
  }
  // bool
  const el = node as Element
  ;(el as any).toggleAttribute(extra!, !!next)
  return next
}
