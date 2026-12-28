import { bind } from './runtime/bind'
import { Component as ModernComponent } from './runtime/component'
import { GEA_DISPOSER } from './runtime/internal-symbols'
import { StoreBase } from './runtime/store-base'
import { isArray, protoOf } from './runtime/store-helpers'
import { subscribe } from './runtime/subscribe'
import { GEA_CREATE_TEMPLATE } from './runtime/symbols'
import { GEA_OBSERVER_REMOVERS } from './symbols'
import { Store } from './store'
import { h } from './h'
import { escapeHtml as geaEscapeHtml, sanitizeAttr as geaSanitizeAttr } from './xss'

type EventMap = Record<string, Record<string, (event: Event) => void>>

/** What shows nothing. */
function isBlank(value: unknown): boolean {
  return value == null || value === false || value === true
}

function hasNodeType(value: unknown): value is Node {
  return !!value && typeof (value as Node).nodeType === 'number'
}

function htmlToNode(html: string): Node {
  const tpl = document.createElement('template')
  tpl.innerHTML = html
  const { content } = tpl
  return content.childNodes.length === 1 ? content.firstChild! : content
}

function valueToNode(value: unknown): Node {
  if (hasNodeType(value)) return value
  if (isArray(value)) {
    const frag = document.createDocumentFragment()
    for (const item of value) if (!isBlank(item)) frag.appendChild(valueToNode(item))
    return frag
  }
  if (typeof value === 'string') return htmlToNode(value)
  return isBlank(value) ? document.createComment('') : document.createTextNode(String(value))
}

function valueToHtml(value: unknown): string {
  if (isArray(value)) return value.map(valueToHtml).join('')
  if (isBlank(value)) return ''
  if (hasNodeType(value)) {
    if (value.nodeType === 11) {
      const container = document.createElement('div')
      container.appendChild(value.cloneNode(true))
      return container.innerHTML
    }
    return (value as Element).outerHTML ?? value.textContent ?? ''
  }
  return String(value)
}

export class RuntimeOnlyComponent<P extends Record<string, any> = Record<string, any>> extends ModernComponent<P> {
  __observer_removers__: Array<() => void> = []
  /** The events are bound and `createdHooks` has run. */
  _runtimeEventsBound = false

  constructor(...args: any[]) {
    super(...args)
    const removers = this.__observer_removers__
    ;(this as any)[GEA_OBSERVER_REMOVERS] = removers
    const originalPush = removers.push.bind(removers)
    removers.push = (...fns: Array<() => void>) => {
      for (const fn of fns) {
        if (typeof fn === 'function') this[GEA_DISPOSER].add(fn)
      }
      return originalPush(...fns)
    }
  }

  template(_props?: P): unknown {
    return ''
  }

  createdHooks(): void {
    /* runtime-only hook */
  }

  get events(): EventMap {
    return {}
  }

  toString(): string {
    return valueToHtml(this.template(this.props))
  }

  [GEA_CREATE_TEMPLATE](_disposer: unknown): Node {
    return valueToNode(this.template(this.props))
  }

  render(parent: Node): void {
    super.render(parent)
    // A component that the compiler wrote out has a template of its own, and
    // its events and hooks with it.
    if (
      this._runtimeEventsBound ||
      protoOf(this)[GEA_CREATE_TEMPLATE] !== RuntimeOnlyComponent.prototype[GEA_CREATE_TEMPLATE]
    ) {
      return
    }
    this._runtimeEventsBound = true
    this._bindRuntimeEvents()
    this.createdHooks()
  }

  _bindRuntimeEvents(): void {
    const root = this.el
    if (!root) return
    const events = this.events
    for (const type in events) {
      const selectors = events[type]
      const listener = (event: Event) => {
        let current = event.target instanceof Element ? event.target : null
        while (current) {
          for (const selector in selectors) {
            if (current.matches(selector)) {
              selectors[selector].call(this, event)
              return
            }
          }
          current = current === root ? null : current.parentElement
        }
      }
      root.addEventListener(type, listener)
      this[GEA_DISPOSER].add(() => root.removeEventListener(type, listener))
    }
  }
}

// Preserve the browser-bundle shape of `window.gea`.
const _default = {
  Component: RuntimeOnlyComponent,
  Store,
  h,
  GEA_OBSERVER_REMOVERS,
}

export { Store, h, GEA_OBSERVER_REMOVERS, geaEscapeHtml, geaSanitizeAttr }

/**
 * What `gea-router.js` takes from this file, so that a page has one runtime:
 * a router that came with a runtime of its own would be a store that no
 * component of the page can follow, and that has no `observe`.
 */
export const forRouter = { StoreBase, subscribe, bind }
export { RuntimeOnlyComponent as Component }
export default _default
