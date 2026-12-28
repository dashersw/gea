/**
 * Closure-compiled Component — slim shell.
 *
 * Public surface: `id`, `el` (getter), `rendered`, `props` (getter),
 * `render(parent)`, `dispose()`, `$(sel)`, `$$(sel)`, `created()`,
 * `onAfterRender()`, `onAfterRenderAsync()`.
 *
 * The compiler emits a `[GEA_CREATE_TEMPLATE](disposer)` method on each user
 * subclass and calls `[GEA_SET_PROPS](thunks)` when installing props.
 */

import { propWriter } from './component-props'
import { removeComponent, renderInto, setProps } from './component-parts'
import getUid from '../uid'
import { GEA_CREATE_TEMPLATE, GEA_ELEMENT } from './symbols'
import { GEA_CREATED_CALLED, GEA_DISPOSER, GEA_SET_PROPS } from './internal-symbols'
import { createDisposer, type Disposer } from './disposer'
import { leanGone } from './compiled-lean-store'
import { StoreBase } from './store-base'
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

export class Component<P extends Record<string, any> = Record<string, any>> extends StoreBase {
  rendered = false

  // `props` must be a plain writable property so user code that does
  // `this.props = { ... }` doesn't throw. The prop protocol overwrites it.
  props: P = {} as P;

  [GEA_ELEMENT] = null as HTMLElement | null;
  [GEA_DISPOSER] = createDisposer() as Disposer;
  [GEA_CREATED_CALLED] = false

  get id(): string {
    return ((this as any)[GEA_COMPONENT_ID] ??= getUid())
  }

  set id(value: string) {
    ;(this as any)[GEA_COMPONENT_ID] = value
  }

  get el(): HTMLElement | null {
    return this[GEA_ELEMENT] ?? null
  }

  /** Compiler-facing: install prop thunks. */
  [GEA_SET_PROPS](thunks: PropThunks<P>): void {
    setProps(this, thunks, propWriter(), Component.prototype)
  }

  /** Compiler-emitted template builder. Default returns an empty fragment. */
  [GEA_CREATE_TEMPLATE](_disposer: Disposer): Node {
    return document.createDocumentFragment()
  }

  render(parent: Node, _index?: number): void {
    renderInto(this, parent, Component.prototype)
  }

  /**
   * User hook — called once the component is in place: after its element was
   * put in its parent, and after that parent was put in its own. A child of a
   * template, of a branch or of a list row is in the page when this runs.
   */
  // Nothing in it, not a comment either: a build goes by that. See `BUILD_FLAGS` in the plugin.
  onAfterRender(): void {}

  /** User hook — compiler schedules this on the next frame when declared. */
  onAfterRenderAsync(): void {
    /* no-op */
  }

  /** User hook — called once during construction (compiler emits the call). */
  created(_props?: P): void {
    /* no-op */
  }

  /**
   * Tear down the component: dispose all reactive subscriptions, remove the
   * root element from the DOM, and null the element reference.
   */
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

/** Default export for helpers importing `{ default: Component }`. */
export default Component
