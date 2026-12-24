import { resetUidCounter } from '@geajs/core/ssr'
import { detectHydrationMismatch } from './mismatch'
import type { GeaComponentConstructor, StoreRegistry } from './types'
import { STORE_IMPL_OWN_KEYS } from './types'

interface RestoreOptions {
  preserveNull?: boolean
}

export function restoreStoreState(registry: StoreRegistry, options?: RestoreOptions): void {
  if (typeof window === 'undefined') return
  const state = window.__GEA_STATE__
  if (!state || typeof state !== 'object') return

  for (const [name, storeInstance] of Object.entries(registry)) {
    const serialized = state[name]
    if (!serialized || typeof serialized !== 'object') continue
    for (const [key, value] of Object.entries(serialized)) {
      if (key === 'constructor' || key === '__proto__' || STORE_IMPL_OWN_KEYS.has(key)) continue
      try {
        // Don't overwrite client-initialized values with null from SSR,
        // unless preserveNull is set (for authoritative server nulls).
        if (value === null && !options?.preserveNull && Reflect.get(storeInstance, key) != null) continue
        Reflect.set(storeInstance, key, value)
      } catch {
        // Skip read-only properties
      }
    }
  }
}

type StreamRoot = HTMLElement & { __geaDeferred?: [string, ChildNode[]][] }

/** True while the parser may still be adding the app markup or its state. */
function stillStreaming(root: StreamRoot): boolean {
  return root.ownerDocument.readyState === 'loading' && !root.__geaDeferred
}

export function hydrate(
  App: GeaComponentConstructor,
  element: HTMLElement | null,
  options?: { storeRegistry?: StoreRegistry },
): void {
  if (!element) {
    throw new Error('[gea-ssr] hydrate: target element not found')
  }

  // An `async` entry script can run before the document has been parsed.
  // Mounting then would lose the state and whatever markup is still to come.
  // A response with deferred chunks creates its queue right after the markup
  // and state; any other response ends the document there.
  const root: StreamRoot = element
  if (stillStreaming(root)) {
    const doc = root.ownerDocument
    const resume = () => {
      if (stillStreaming(root)) return
      observer.disconnect()
      doc.removeEventListener('DOMContentLoaded', resume)
      hydrate(App, element, options)
    }
    const observer = new MutationObserver(resume)
    observer.observe(root, { childList: true })
    doc.addEventListener('DOMContentLoaded', resume)
    return
  }

  // Restore store state from server before re-rendering so the client picks
  // up the same initial state.
  if (options?.storeRegistry) {
    restoreStoreState(options.storeRegistry)
  }

  // Reset UID counter to match SSR-generated IDs so component IDs align with DOM
  resetUidCounter(0)

  // The state script is part of the transport, not the component's HTML.
  let serverHtml = ''
  if (import.meta.env?.DEV) {
    const last = element.lastElementChild
    if (last?.localName === 'script' && last.textContent?.startsWith('window.__GEA_STATE__=')) last.remove()
    serverHtml = element.innerHTML
  }

  // Compiled templates mount fresh bindings. Move already resolved content
  // into the new placeholders once. Later chunks fill the live placeholders
  // directly. A placeholder is the node the template created, so the app can
  // still remove, move or restyle it with its streamed content inside.
  const deferred = root.__geaDeferred
  if (deferred) delete root.__geaDeferred
  element.replaceChildren()
  new App().render(element)
  if (deferred) {
    for (const [id, nodes] of deferred) {
      const slot = element.ownerDocument.getElementById(id)
      if (slot && element.contains(slot)) slot.replaceChildren(...nodes)
    }
  }

  if (import.meta.env?.DEV && serverHtml) {
    const mismatch = detectHydrationMismatch(
      { innerHTML: serverHtml },
      element,
      deferred?.map(([id]) => id),
    )
    if (mismatch) {
      console.warn(
        '[gea-ssr] Hydration mismatch detected.\n' +
          'Server HTML: ' +
          mismatch.server.slice(0, 200) +
          '\n' +
          'Client HTML: ' +
          mismatch.client.slice(0, 200),
      )
    }
  }
}
