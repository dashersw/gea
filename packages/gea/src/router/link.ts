import { bind } from '../runtime/bind'
import { Component } from '../runtime/component'
import type { Disposer } from '../runtime/disposer'
import { reactiveAttr } from '../runtime/reactive-attr'
import { reactiveText } from '../runtime/reactive-text'
import { GEA_CREATE_TEMPLATE } from '../runtime/symbols'
import { subscribe } from '../runtime/subscribe'
import { GEA_PROXY_RAW } from '../runtime/symbols'
import { getDefaultRouter } from './context'

export interface LinkProps {
  to: string
  replace?: boolean
  exact?: boolean
  class?: string
  label?: string
  children?: string
  target?: string
  rel?: string
  onNavigate?: (e: MouseEvent) => void
}

interface LinkPrivate {
  observerRemover: (() => void) | null
  /** The `class` prop as it is now, without the `active` the link adds. */
  base: string
}

const _lp = new WeakMap<object, LinkPrivate>()

function rawLink(l: Link): object {
  return (l as any)[GEA_PROXY_RAW] ?? l
}

function lp(link: Link): LinkPrivate {
  const key = rawLink(link)
  let p = _lp.get(key)
  if (!p) {
    p = { observerRemover: null, base: '' }
    _lp.set(key, p)
  }
  return p
}

/** The link no longer hears its element `el`, nor the router. */
function release(link: Link, el: any): void {
  const p = lp(link)
  if (el?.__geaLinkHandler) {
    el.removeEventListener('click', el.__geaLinkHandler)
    delete el.__geaLinkHandler
  }
  p.observerRemover?.()
  p.observerRemover = null
}

export default class Link extends Component<LinkProps> {
  // What the link shows follows its props, as in a compiled template: each
  // is read again when what it was computed from changes.
  _createLinkTemplate(d: Disposer) {
    const props = (): LinkProps => (this.props || {}) as LinkProps
    const el = document.createElement('a')
    el.id = this.id
    reactiveAttr(el, d, this, 'href', () => props().to)
    reactiveAttr(el, d, this, 'target', () => props().target || null)
    reactiveAttr(el, d, this, 'rel', () => props().rel || null)
    const p = lp(this)
    bind(
      d,
      this,
      // Whether the link is active depends on `to` and `exact` too.
      () => {
        const now = props()
        return [now.class, now.to, now.exact]
      },
      (read) => {
        const given = read ? (read as unknown[])[0] : undefined
        p.base = given ? String(given) : ''
        _updateActive(this, getDefaultRouter(), el)
      },
    )
    // A boolean shows nothing, as in a template. A number shows, 0 included.
    const content = el.appendChild(document.createTextNode(''))
    reactiveText(content, d, this, () => props().children ?? props().label ?? '')
    return el
  }

  onAfterRender() {
    const el = this.el as HTMLAnchorElement
    if (!el) return
    release(this, el)

    const onClick = (e: MouseEvent) => {
      const to = this.props.to
      if (!to) return
      if (to.startsWith('http://') || to.startsWith('https://')) return
      if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
      e.preventDefault()
      this.props.onNavigate?.(e)
      const router = getDefaultRouter()
      if (router) {
        this.props.replace ? router.replace(to) : router.push(to)
      }
    }
    ;(el as any).__geaLinkHandler = onClick
    el.addEventListener('click', onClick)

    const router = getDefaultRouter()
    if (router) {
      _updateActive(this, router)
      lp(this).observerRemover = subscribe(router, ['path'], () => _updateActive(this, router))
    }
  }

  dispose() {
    release(this, this.el)
    super.dispose()
  }
}

Object.defineProperty(Link.prototype, GEA_CREATE_TEMPLATE, {
  value: (Link.prototype as any)._createLinkTemplate,
  enumerable: false,
  writable: true,
  configurable: true,
})

function _updateActive(link: Link, router: any, el = link.el as HTMLAnchorElement | null): void {
  if (!el) return
  const props = (link.props || {}) as LinkProps
  const to = props.to
  const active = !!router && to != null && !!(props.exact ? router.isExact(to) : router.isActive(to))
  if (active) {
    el.setAttribute('data-active', '')
  } else {
    el.removeAttribute('data-active')
  }
  const base = lp(link).base
  const nextClass = active && !base.split(/\s+/).includes('active') ? (base ? `${base} active` : 'active') : base
  if (nextClass) el.setAttribute('class', nextClass)
  else el.removeAttribute('class')
}
