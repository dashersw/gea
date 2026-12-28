import { createComponentProps } from './component-props'
import { GEA_CREATE_TEMPLATE, GEA_DOM_COMPONENT, GEA_ELEMENT, GEA_ON_PROP_CHANGE } from './symbols'
import { GEA_CREATED_CALLED, GEA_DISPOSER } from './internal-symbols'
import type { Disposer } from './disposer'
import type { Renderable } from './renderable'
import { afterRender, beginMount, endMount, failMount } from './after-render'

// `Component`, `CompiledComponent` and `CompiledReactiveComponent` are one
// component in three classes: they differ in what else each is, a store, a
// plain object, a compiled store. What they do as components is here, once,
// for a page that has more than one of them.

// See `page`: the compiler puts the answer in place of the name.
declare const __GEA_AFTER_RENDER__: unknown

const GEA_LAST_PROP_VALUES = Symbol()

/** What the three classes have in common. */
export interface Whole {
  rendered: boolean
  props: any
  [GEA_ELEMENT]: HTMLElement | null
  [GEA_DISPOSER]: Disposer
  [GEA_CREATED_CALLED]: boolean
  [GEA_CREATE_TEMPLATE](disposer: Disposer): Renderable
  created(props?: any): void
  onAfterRender(): void
}

/** The class of a component, as far as it says which hooks an application wrote. */
export interface Hooks {
  created(props?: any): void
  onAfterRender(): void
}

type Thunks = Record<string, () => unknown>
type Writer = Parameters<typeof createComponentProps>[1]

/** Runs `created()`, once in the life of a component. */
function callCreated(c: Whole, base: Hooks): void {
  if (c[GEA_CREATED_CALLED]) return
  c[GEA_CREATED_CALLED] = true
  if (c.created !== base.created) c.created(c.props)
}

/** The props of `c` are read through `thunks` from now on. A prop that changed is told to the component. */
export function setProps(c: Whole, thunks: object, writer: Writer, base: Hooks): void {
  const self = c as Whole & { [GEA_ON_PROP_CHANGE]?: unknown; [GEA_LAST_PROP_VALUES]?: Record<string, unknown> }
  // Props that are given before `created()` ran are no change of a prop.
  const notify = c[GEA_CREATED_CALLED] && self[GEA_ON_PROP_CHANGE]
  const before = self[GEA_LAST_PROP_VALUES]
  c.props = createComponentProps(thunks as Thunks, writer, c[GEA_DISPOSER])
  const now: Record<string, unknown> = {}
  for (const key in thunks) now[key] = c.props?.[key]
  self[GEA_LAST_PROP_VALUES] = now
  callCreated(c, base)
  if (typeof notify === 'function') {
    for (const key in thunks) {
      const prev = before?.[key]
      const next = c.props?.[key]
      if (next !== prev || (prev !== null && typeof prev === 'object')) notify.call(c, key, next)
    }
  }
}

/** Render `c` at the end of `parent`. */
export function renderInto(c: Whole, parent: Node, base: Hooks): void {
  // A component at the root of a page was given no props: `created()` runs here.
  callCreated(c, base)
  if (typeof __GEA_AFTER_RENDER__ === 'undefined' || !!__GEA_AFTER_RENDER__) beginMount()
  try {
    let node = c[GEA_CREATE_TEMPLATE](c[GEA_DISPOSER]) as any
    // A template that gives nothing to show, `cond && <div />` included.
    if (node == null || typeof node === 'boolean') node = document.createComment('')
    // A template that gives a string, a number or an array of them.
    if (typeof node.nodeType !== 'number') {
      if (Array.isArray(node)) {
        const frag = document.createDocumentFragment()
        for (const n of node) {
          if (n == null || typeof n === 'boolean') continue
          frag.append(typeof n.nodeType === 'number' ? n : String(n))
        }
        node = frag
      } else {
        node = document.createTextNode(String(node))
      }
    }
    parent.appendChild(node)
    // 11 is a fragment, 1 an element: `instanceof` fails across realms.
    if (node.nodeType === 11) c[GEA_ELEMENT] = (parent as Element).lastElementChild as HTMLElement | null
    else if (node.nodeType === 1) c[GEA_ELEMENT] = node
    const el = c[GEA_ELEMENT] as (HTMLElement & { [GEA_DOM_COMPONENT]?: unknown }) | null
    if (el) el[GEA_DOM_COMPONENT] = c
    c.rendered = true
    if (
      (typeof __GEA_AFTER_RENDER__ === 'undefined' || !!__GEA_AFTER_RENDER__) &&
      c.onAfterRender !== base.onAfterRender
    )
      afterRender(c)
  } catch (error) {
    if (typeof __GEA_AFTER_RENDER__ === 'undefined' || !!__GEA_AFTER_RENDER__) failMount()
    throw error
  }
  if (typeof __GEA_AFTER_RENDER__ === 'undefined' || !!__GEA_AFTER_RENDER__) endMount()
}

/** `c` is disposed of: its bindings go, and its element leaves the page. */
export function removeComponent(c: Whole): void {
  c[GEA_DISPOSER].dispose()
  // Not `e.remove()`: a form answers that with its control of that name.
  const e = c[GEA_ELEMENT]
  e?.parentNode?.removeChild(e)
  c[GEA_ELEMENT] = null
}
