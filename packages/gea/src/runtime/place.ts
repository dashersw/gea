import type { Disposer } from './disposer'
import { GEA_SET_PROPS } from './internal-symbols'
import { GEA_PARENT_COMPONENT } from './symbols'

// What stands at a place of a template: a text, a function component, a
// component of a class. The compiler calls these where it would otherwise
// write the same statements out at every such place.

/** An empty text stands where `marker` stood. */
export function textAt(marker: Comment): Text {
  const text = document.createTextNode('')
  marker.replaceWith(text)
  return text
}

type Placed = { nodeType?: number; remove?(): void } | null | undefined

/** What the function component `fn` gives stands where `anchor` stood, until `disposer` is done with. */
export function placeFn<P>(
  fn: (props: P, disposer: Disposer) => unknown,
  props: P,
  disposer: Disposer,
  anchor: Comment,
): void {
  const d = disposer.child()
  const out = fn(props, d) as Placed
  if (out?.nodeType) {
    anchor.replaceWith(out as Node)
    // A fragment gave its nodes away: it has no place to leave.
    d.add(() => out.remove?.())
  }
}

interface Child {
  el: Element | null
  render(parent: Node): void
  dispose(): void
  [GEA_PARENT_COMPONENT]?: unknown
  [GEA_SET_PROPS]?(thunks: object): void
}

/** A component of the class `C` stands where `anchor` stood, with `thunks` for its props. */
export function placeClass(
  C: new () => Child,
  anchor: Comment,
  disposer: Disposer,
  owner: unknown,
  thunks: object,
): void {
  const parent = anchor.parentNode!
  const c = new C()
  c[GEA_PARENT_COMPONENT] = owner
  // Registered before the child mounts: if `created()` or the template
  // throws, the scope that was mounting it still disposes what it built.
  disposer.add(() => c.dispose())
  c[GEA_SET_PROPS]?.(thunks)
  c.render(parent)
  const el = c.el
  if (el && anchor.parentNode === parent) {
    parent.insertBefore(el, anchor)
    anchor.remove()
  }
}
