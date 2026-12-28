import { StoreBase } from '../runtime/store-base'
import type { RouteMap, RouterOptions, NavigationTarget, RouteComponent, ResolvedRoute } from './types'
import { resolveRoute } from './resolve'
import { runGuards } from './guard'
import { resolveLazy } from './lazy'
import { parseQuery } from './query'
import { clearDefaultRouter, getSSRRouterResolver, setDefaultRouter, setSSRRouterResolver } from './context'

/** A path without its query and hash. */
function pathOnly(path: string): string {
  return path.split(/[?#]/)[0]
}

function buildUrl(target: string | NavigationTarget): string {
  if (typeof target === 'string') return target

  const { path, query, hash } = target
  let search = ''
  if (query) {
    for (const [key, val] of Object.entries(query)) {
      for (const v of Array.isArray(val) ? val : [val]) {
        search += `${search ? '&' : '?'}${encodeURIComponent(key)}=${encodeURIComponent(v)}`
      }
    }
  }
  return path + search + (hash ? (hash.startsWith('#') ? hash : '#' + hash) : '')
}

function hasWindow(): boolean {
  return typeof window !== 'undefined'
}

interface RouterPrivate {
  routes: RouteMap
  base: string
  scroll?: boolean
  /** The page of the route, and what a guard shows in its place. */
  page: any
  guard: any
  /** The layouts around the page, and the query mode of each that has one. */
  layouts: any[]
  modes: ResolvedRoute['queryModes']
  /** How many entries this router pushed. Kept in the state of each. */
  index: number
  onPop: () => void
  onClick: (e: MouseEvent) => void
}

const ROUTER_PRIVATE = Symbol()

function rp(router: Router): RouterPrivate {
  return (router as any)[ROUTER_PRIVATE]
}

/** What is shown inside the layouts. */
function pageOf(p: RouterPrivate): any {
  return p.guard ?? p.page
}

export class Router<T extends RouteMap = RouteMap> extends StoreBase {
  static get _ssrRouterResolver(): (() => object | null) | null {
    return getSSRRouterResolver()
  }

  static set _ssrRouterResolver(resolver: (() => object | null) | null) {
    setSSRRouterResolver(resolver)
  }

  readonly routeConfig: T
  path = ''
  route = ''
  params: Record<string, string> = {}
  query: Record<string, string | string[]> = {}
  hash = ''
  matches: string[] = []
  error: string | null = null

  constructor(routes?: T, options?: RouterOptions) {
    super()

    this.routeConfig = (routes ?? {}) as T

    const p: RouterPrivate = {
      routes: routes ?? {},
      base: options?.base ?? '',
      scroll: options?.scroll,
      page: null,
      guard: null,
      layouts: [],
      modes: new Map(),
      index: 0,
      onPop: () => _resolve(this),
      onClick: (e) => {
        if (e.defaultPrevented) return
        const anchor = (e.target as HTMLElement)?.closest?.('a[href]')
        const href = anchor?.getAttribute('href')
        // Another site, a download, another window: the browser's to follow.
        if (!href || /^(https?:)?\/\//.test(href)) return
        if (anchor!.hasAttribute('download') || anchor!.getAttribute('target') === '_blank') return
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return

        e.preventDefault()
        this.push(href)
      },
    }
    ;(this as any)[ROUTER_PRIVATE] = p
    setDefaultRouter(this)

    window.addEventListener('popstate', p.onPop)
    document.addEventListener('click', p.onClick)

    _resolve(this)
  }

  setRoutes(routes: RouteMap): void {
    rp(this).routes = routes
    ;(this as any).routeConfig = routes
    _resolve(this)
  }

  get page(): any {
    return pageOf(rp(this))
  }

  push(target: string | NavigationTarget): void {
    _navigate(this, target, 'push')
  }

  navigate(target: string | NavigationTarget): void {
    this.push(target)
  }

  replace(target: string | NavigationTarget): void {
    _navigate(this, target, 'replace')
  }

  back(): void {
    if (hasWindow()) window.history.back()
  }

  forward(): void {
    if (hasWindow()) window.history.forward()
  }

  go(delta: number): void {
    if (hasWindow()) window.history.go(delta)
  }

  get layoutCount(): number {
    return rp(this).layouts.length
  }

  getComponentAtDepth(depth: number): { component: any; props: Record<string, any>; cacheKey: string | null } | null {
    const p = rp(this)
    const { layouts } = p
    const isLayout = depth < layouts.length
    const component = isLayout ? layouts[depth] : depth === layouts.length ? pageOf(p) : null
    if (!isLayout && !component) return null

    const props: Record<string, any> = { ...this.params }
    let cacheKey: string | null = null
    if (isLayout) {
      props.route = this.route
      props.page = layouts[depth + 1] ?? pageOf(p)

      const mode = p.modes.get(depth)
      if (mode) {
        props.activeKey = cacheKey = mode.activeKey
        props.keys = mode.keys
        props.navigate = (key: string) => {
          const sp = new URLSearchParams(window.location.search)
          sp.set(mode.param, key)
          this.replace({ path: this.path, query: Object.fromEntries(sp) })
        }
      }
    }
    return { component, props, cacheKey }
  }

  isActive(path: string): boolean {
    const p = pathOnly(path)
    if (p === '/') return this.path === '/'
    return this.path === p || this.path.startsWith(p + '/')
  }

  isExact(path: string): boolean {
    return this.path === pathOnly(path)
  }

  dispose(): void {
    if (hasWindow()) {
      const p = rp(this)
      window.removeEventListener('popstate', p.onPop)
      document.removeEventListener('click', p.onClick)
    }
    clearDefaultRouter(this)
  }
}

function _navigate(router: Router, target: string | NavigationTarget, method?: 'push' | 'replace'): void {
  if (!hasWindow()) return
  const p = rp(router)
  const url = p.base + buildUrl(target)
  const push = method === 'push'
  const { history, location } = window

  if (push) {
    if (location.pathname + location.search + location.hash === url) return
    p.index++
  }
  history[push ? 'pushState' : 'replaceState']({ index: p.index }, '', url)

  _resolve(router)

  if (p.scroll && push) window.scrollTo(0, 0)
}

function _resolve(router: Router): void {
  if (!hasWindow()) return
  const p = rp(router)
  const { base } = p
  const { search, hash, pathname } = window.location
  const path = base && pathname.startsWith(base) ? pathname.slice(base.length) || '/' : pathname

  const resolved = resolveRoute(p.routes, path, search)

  /** The fields of the router say where the page is. */
  const locate = (): void => {
    router.path = path
    router.route = resolved.pattern
    router.params = resolved.params
    router.query = parseQuery(search)
    router.hash = hash
    router.matches = resolved.matches
  }
  const show = (): void => {
    p.guard = null
    p.page = resolved.component
    p.layouts = resolved.layouts
    p.modes = resolved.queryModes
    router.error = null
    locate()
  }

  if (resolved.redirect) return _navigate(router, resolved.redirect, resolved.redirectMethod)

  const guardResult = runGuards(resolved.guards)
  if (guardResult !== true) {
    if (typeof guardResult === 'string') return _navigate(router, guardResult)
    p.guard = guardResult
  } else if (resolved.lazyLoader) {
    resolveLazy(resolved.lazyLoader)
      .then((component: RouteComponent) => {
        resolved.component = component
        show()
      })
      .catch((err: Error) => {
        router.error = err?.message ?? 'Failed to load route component'
        p.page = p.guard = null
        locate()
      })
  } else return show()
  locate()
}

/** @deprecated Use Router instead */
export const GeaRouter = Router
