import { GEA_DOM_COMPONENT } from './symbols'
import { GEA_CREATED_CALLED, GEA_DISPOSER } from './internal-symbols'
import { GEA_STATIC_ELEMENT, GEA_STATIC_NODES, GEA_STATIC_TEMPLATE } from './compiled-static-symbols'
import { createDisposer, type Disposer } from './disposer'
import { beginMount, endMount, failMount } from './mounts'

// See `page`: the compiler puts the answer in place of the name.
declare const __GEA_AFTER_RENDER__: unknown

export class CompiledStaticComponent {
  rendered = false;
  [GEA_STATIC_ELEMENT] = null as HTMLElement | null;
  [GEA_STATIC_NODES]: Node[] = [];
  [GEA_DISPOSER] = createDisposer() as Disposer;
  [GEA_CREATED_CALLED] = false

  get el(): HTMLElement | null {
    return this[GEA_STATIC_ELEMENT]
  }

  [GEA_STATIC_TEMPLATE](_disposer: Disposer): Node {
    return document.createDocumentFragment()
  }

  created(): void {
    /* no-op */
  }

  render(parent: Node, _index?: number): void {
    if (!this[GEA_CREATED_CALLED]) {
      this[GEA_CREATED_CALLED] = true
      this.created()
    }
    // The children of this template are told that they rendered once it is
    // in place: see `after-render`.
    if (typeof __GEA_AFTER_RENDER__ === 'undefined' || !!__GEA_AFTER_RENDER__) beginMount()
    try {
      const node = this[GEA_STATIC_TEMPLATE](this[GEA_DISPOSER])
      let el: any = null
      // Appending a fragment empties it, so capture its roots before insertion.
      for (const root of node.nodeType === 11 ? node.childNodes : [node]) {
        this[GEA_STATIC_NODES].push(root)
        if (root.nodeType === 1) el = root
      }
      this[GEA_STATIC_ELEMENT] = el
      parent.appendChild(node)
      if (el) el[GEA_DOM_COMPONENT] = this
      this.rendered = true
    } catch (error) {
      if (typeof __GEA_AFTER_RENDER__ === 'undefined' || !!__GEA_AFTER_RENDER__) failMount()
      throw error
    }
    if (typeof __GEA_AFTER_RENDER__ === 'undefined' || !!__GEA_AFTER_RENDER__) endMount()
  }

  dispose(): void {
    this[GEA_DISPOSER].dispose()
    for (const node of this[GEA_STATIC_NODES]) node.parentNode?.removeChild(node)
    this[GEA_STATIC_NODES] = []
    this[GEA_STATIC_ELEMENT] = null
  }
}

export default CompiledStaticComponent
