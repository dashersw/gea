import { resetUidCounter } from '@geajs/core/ssr'
import { GEA_SET_PROPS } from '@geajs/core/compiler-runtime'
import type { GeaComponentConstructor } from './types'
import { parseHTML } from 'linkedom'

const SSR_UID_SEED = 0

/** Reset the UID counter to the deterministic SSR seed.
 *  Call before renderToString and before hydrate to get matching IDs. */
export function resetSSRIds(): void {
  resetUidCounter(SSR_UID_SEED)
}

export interface RenderOptions {
  onRenderError?: (error: Error) => string
}

/** Install a linkedom-backed DOM as globals for the render pass. v2 templates
 *  rely on `document.createElement('template')` at module-top eval time, so
 *  the globals must be in place before the user's module is imported. This
 *  helper also covers template-clone, setAttribute, classList, etc. — the
 *  narrow surface reactive-* and keyedList actually use. */
function installDom(): () => void {
  const { window, document } = parseHTML('<!doctype html><html><body><div id="__gea_ssr_root"></div></body></html>')
  const prev: Record<string, unknown> = {
    window: (globalThis as any).window,
    document: (globalThis as any).document,
    HTMLElement: (globalThis as any).HTMLElement,
    Element: (globalThis as any).Element,
    Node: (globalThis as any).Node,
    DocumentFragment: (globalThis as any).DocumentFragment,
    Event: (globalThis as any).Event,
    CustomEvent: (globalThis as any).CustomEvent,
  }
  Object.assign(globalThis as any, {
    window,
    document,
    HTMLElement: (window as any).HTMLElement,
    Element: (window as any).Element,
    Node: (window as any).Node,
    DocumentFragment: (window as any).DocumentFragment,
    Event: (window as any).Event,
    CustomEvent: (window as any).CustomEvent,
  })
  return () => {
    Object.assign(globalThis as any, prev)
  }
}

/** linkedom's `<select>` has a read-only `value`, so a `value` binding on one
 *  threw during render. Give it the browser's setter: the first option with
 *  that value becomes the selected one. */
function installSelectValue(): void {
  const proto = Object.getPrototypeOf(parseHTML('<select></select>').document.querySelector('select'))
  const value = Object.getOwnPropertyDescriptor(proto, 'value')
  if (!value || value.set) return
  Object.defineProperty(proto, 'value', {
    ...value,
    set(this: Element, next: unknown) {
      let found = false
      for (const option of this.querySelectorAll('option')) {
        const own = option.getAttribute('value') ?? (option.textContent ?? '').trim().replace(/\s+/g, ' ')
        const selected = !found && own === String(next)
        if (selected) found = true
        option.toggleAttribute('selected', selected)
      }
    },
  })
}

/** linkedom keeps the text on each side of a character reference apart:
 *  `a &amp; b` is three text nodes there and one in a browser. A compiled
 *  template finds its nodes by their position among their siblings, so text
 *  that a browser would read as one node is merged after each parse. */
function installTextMerging(): void {
  let proto = Object.getPrototypeOf(parseHTML('<template></template>').document.querySelector('template'))
  while (proto && !Object.getOwnPropertyDescriptor(proto, 'innerHTML')) proto = Object.getPrototypeOf(proto)
  const inner = proto && Object.getOwnPropertyDescriptor(proto, 'innerHTML')
  if (!inner?.set || (inner.set as { merges?: boolean }).merges) return
  const set = function (this: Element, markup: string): void {
    inner.set!.call(this, markup)
    this.normalize()
    ;(this as Partial<HTMLTemplateElement>).content?.normalize()
  }
  ;(set as { merges?: boolean }).merges = true
  Object.defineProperty(proto, 'innerHTML', { ...inner, set })
}

installSelectValue()
installTextMerging()

// Install DOM globals at module import so user modules loaded via
// `ssrLoadModule` after this module see `document` at template-eval time.
// (The install is harmless in repeat calls and gets restored when the
// final server shuts down.)
installDom()

export function renderToString(
  ComponentClass: GeaComponentConstructor,
  props?: Record<string, unknown>,
  options?: RenderOptions,
): string {
  resetSSRIds()
  // Fresh DOM per request (linkedom is lightweight — no re-use concerns).
  const restoreDom = installDom()
  try {
    const container = document.getElementById('__gea_ssr_root')!
    const instance = new ComponentClass()
    let html: string
    try {
      if (props && GEA_SET_PROPS in instance && typeof instance[GEA_SET_PROPS] === 'function') {
        const thunks: Record<string, () => unknown> = {}
        for (const [key, value] of Object.entries(props)) thunks[key] = () => value
        if (Object.keys(thunks).length) instance[GEA_SET_PROPS](thunks)
      }
      instance.render(container)
      html = container.innerHTML
    } catch (error) {
      // A component that failed to mount may not survive its own `dispose()`.
      // The render error is the one to report.
      try {
        instance.dispose?.()
      } catch {
        /* reported error stays the render error */
      }
      throw error
    }
    instance.dispose?.()
    return html
  } catch (error) {
    if (options?.onRenderError) {
      const err = error instanceof Error ? error : new Error(String(error))
      return options.onRenderError(err)
    }
    throw error
  } finally {
    restoreDom()
  }
}
