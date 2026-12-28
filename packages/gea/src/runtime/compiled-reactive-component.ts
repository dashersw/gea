import { classWriter, propWriter } from './component-props'
import { removeComponent, renderInto, setProps } from './component-parts'
import { GEA_CREATE_TEMPLATE, GEA_ELEMENT } from './symbols'
import { GEA_CREATED_CALLED, GEA_DISPOSER, GEA_SET_PROPS } from './internal-symbols'
import { createDisposer, type Disposer } from './disposer'
import { CompiledStore } from './compiled-store'
import { leanGone } from './compiled-lean-store'
import { getComponentId } from './component-id'
import type { Renderable } from './renderable'

/**
 * One thunk per prop of `P`, each returning that prop's own type.
 *
 * Generic rather than a flat dictionary so a component's props keep their
 * declared types all the way through `GEA_SET_PROPS` — the compiler emits one
 * thunk per JSX attribute, so the mapping is exact at every instantiation.
 *
 * `children` is intersected in separately (not folded into the mapped part)
 * because JSX always permits a childless invocation regardless of whether
 * `P` declares a `children` field — the compiler attaches a children thunk
 * whenever the call site has JSX children, independent of `P`'s own shape.
 */
type PropThunks<P> = { [K in keyof P]: () => P[K] } & { children?: () => Renderable }
const GEA_COMPONENT_ID = Symbol()

export class CompiledReactiveComponent<P extends Record<string, any> = Record<string, any>> extends CompiledStore {
  rendered = false
  props: P = {} as P;

  [GEA_ELEMENT] = null as HTMLElement | null;
  [GEA_DISPOSER] = createDisposer() as Disposer;
  [GEA_CREATED_CALLED] = false

  get id(): string {
    return ((this as any)[GEA_COMPONENT_ID] ??= getComponentId())
  }

  set id(value: string) {
    ;(this as any)[GEA_COMPONENT_ID] = value
  }

  get el(): HTMLElement | null {
    return this[GEA_ELEMENT] ?? null
  }

  [GEA_SET_PROPS](thunks: PropThunks<P>): void {
    setProps(
      this,
      thunks,
      this.constructor === CompiledReactiveComponent ? propWriter() : classWriter(this),
      CompiledReactiveComponent.prototype,
    )
  }

  [GEA_CREATE_TEMPLATE](_disposer: Disposer): Node {
    return document.createDocumentFragment()
  }

  render(parent: Node, _index?: number): void {
    renderInto(this, parent, CompiledReactiveComponent.prototype)
  }

  // Nothing in it, not a comment either: a build goes by that. See `BUILD_FLAGS` in the plugin.
  onAfterRender(): void {}

  created(_props?: P): void {
    /* no-op */
  }

  dispose(): void {
    removeComponent(this)
    leanGone(this)
  }

  $(sel: string): Element | null {
    return this[GEA_ELEMENT]?.querySelector(sel) ?? null
  }

  $$(sel: string): Element[] {
    return [...(this[GEA_ELEMENT]?.querySelectorAll(sel) ?? [])]
  }
}

export default CompiledReactiveComponent
