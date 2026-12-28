import { classWriter, createComponentProps } from './component-props'
import { GEA_CREATE_TEMPLATE, GEA_DOM_COMPONENT, GEA_ELEMENT } from './symbols'
import { GEA_DISPOSER, GEA_SET_PROPS } from './internal-symbols'
import { createDisposer, type Disposer } from './disposer'
import { createLeanProxy, leanGone, leanObserve } from './compiled-lean-store'
import type { Change } from '../store'
import { beginMount, endMount, failMount } from './mounts'

// See `page`: the compiler puts the answer in place of the name.
declare const __GEA_AFTER_RENDER__: unknown

/** Same observer shape as the compiled stores; see `compiled-store.ts`. */
type Handler = (value: unknown, changes: Change[]) => void
/**
 * One thunk per prop of `P`, each returning that prop's own type.
 *
 * Generic rather than a flat dictionary so a component's props keep their
 * declared types all the way through `GEA_SET_PROPS` — the compiler emits one
 * thunk per JSX attribute, so the mapping is exact at every instantiation.
 */
type PropThunks<P> = { [K in keyof P]: () => P[K] }
const GEA_COMPONENT_ID: unique symbol = Symbol()
let nextComponentId = 0

export class CompiledTinyReactiveComponent<P extends Record<string, any> = Record<string, any>> {
  rendered = false
  props: P = {} as P;
  [GEA_ELEMENT] = null as HTMLElement | null;
  [GEA_DISPOSER] = createDisposer() as Disposer;
  [GEA_COMPONENT_ID]?: string

  constructor() {
    return createLeanProxy(this)
  }

  get id(): string {
    return (this[GEA_COMPONENT_ID] ??= '_' + nextComponentId++)
  }

  set id(value: string) {
    this[GEA_COMPONENT_ID] = value
  }

  get el(): HTMLElement | null {
    return this[GEA_ELEMENT] ?? null
  }

  [GEA_SET_PROPS](thunks: PropThunks<P>): void {
    this.props = createComponentProps<P>(thunks, classWriter(this), this[GEA_DISPOSER])
  }

  render(parent: Node, _index?: number): void {
    // The children of this template are told that they rendered once it is
    // in place: see `after-render`.
    if (typeof __GEA_AFTER_RENDER__ === 'undefined' || !!__GEA_AFTER_RENDER__) beginMount()
    try {
      const node = this[GEA_CREATE_TEMPLATE](this[GEA_DISPOSER])
      parent.appendChild(node)
      if (node.nodeType === 11) this[GEA_ELEMENT] = (parent as Element).lastElementChild as HTMLElement | null
      else if (node.nodeType === 1) this[GEA_ELEMENT] = node as HTMLElement
      const el = this[GEA_ELEMENT]
      if (el) (el as HTMLElement & { [GEA_DOM_COMPONENT]?: unknown })[GEA_DOM_COMPONENT] = this
      this.rendered = true
    } catch (error) {
      if (typeof __GEA_AFTER_RENDER__ === 'undefined' || !!__GEA_AFTER_RENDER__) failMount()
      throw error
    }
    if (typeof __GEA_AFTER_RENDER__ === 'undefined' || !!__GEA_AFTER_RENDER__) endMount()
  }

  observe(pathOrProp: string | readonly string[], handler: Handler, internal?: symbol): () => void {
    return leanObserve(this, pathOrProp, handler, internal)
  }

  dispose(): void {
    this[GEA_DISPOSER].dispose()
    this[GEA_ELEMENT]?.remove()
    this[GEA_ELEMENT] = null
    leanGone(this)
  }

  $(sel: string): Element | null {
    return this[GEA_ELEMENT]?.querySelector(sel) ?? null
  }

  $$(sel: string): Element[] {
    return [...(this[GEA_ELEMENT]?.querySelectorAll(sel) ?? [])]
  }

  created(_props?: P): void {
    /* no-op */
  }

  // Nothing in it, not a comment either: a build goes by that. See `BUILD_FLAGS` in the plugin.
  onAfterRender(): void {}
}

export default CompiledTinyReactiveComponent
