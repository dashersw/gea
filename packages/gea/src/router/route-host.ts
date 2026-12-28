import type { Component } from '../runtime/component'
import { GEA_SET_PROPS } from '../runtime/internal-symbols'
import {
  GEA_CHILD_COMPONENTS,
  GEA_CREATE_TEMPLATE,
  GEA_DOM_COMPILED_CHILD_ROOT,
  GEA_ELEMENT,
  GEA_IS_ROUTER_OUTLET,
  GEA_PARENT_COMPONENT,
  GEA_ROUTER_DEPTH,
  GEA_ROUTER_REF,
} from '../symbols'
import { subscribe } from '../runtime/subscribe'
import { getDefaultRouter } from './context'
import type { Router } from './router'

export interface RouteHostState {
  /** The page shown, and its class. */
  child: Component | null
  shown: any
  /** What it was shown for: the cache key of its layout, and the path. */
  key: string | null
  path?: string
  /** What stops following the router. */
  off: Array<() => void>
  /** The routes given to the host were given to the router. */
  routed?: boolean
}

const ROUTE_HOST_STATE = Symbol()

export function routeHostState(host: object): RouteHostState {
  return ((host as any)[ROUTE_HOST_STATE] ??= { child: null, shown: null, key: null, off: [] })
}

export function createRouteHostElement(host: Component): HTMLDivElement {
  const el = document.createElement('div')
  el.id = host.id
  return el
}

export function defineRouteHostPrototype(proto: object, templateMethod: string | symbol): void {
  Object.defineProperty(proto, GEA_IS_ROUTER_OUTLET, { value: true, configurable: true })
  Object.defineProperty(proto, templateMethod, {
    value: (proto as any)._createRouteHostTemplate,
    writable: true,
    configurable: true,
  })
}

export function resolveNestedRouteHost(host: Component): { depth: number; router: Router | null } {
  let depth = 0
  let router: Router | null = null
  let parent: any = (host as any)[GEA_PARENT_COMPONENT]
  while (parent) {
    if (parent[GEA_IS_ROUTER_OUTLET]) {
      depth = parent[GEA_ROUTER_DEPTH] + 1
      router = parent[GEA_ROUTER_REF] ?? parent.props?.router ?? null
      break
    }
    parent = parent[GEA_PARENT_COMPONENT]
  }
  return { depth, router: router ?? getDefaultRouter() }
}

export function bindRouteHost(host: Component, state: RouteHostState, router: Router, update: () => void): void {
  if (router === (host as any)[GEA_ROUTER_REF] && state.off.length) return

  unbind(state)
  ;(host as any)[GEA_ROUTER_REF] = router

  // The fields of the router are followed as any binding follows a store.
  for (const field of ['path', 'error', 'query']) state.off.push(subscribe(router, [field], update))
}

function unbind(state: RouteHostState): void {
  for (const remove of state.off) remove()
  state.off = []
}

export function disposeRouteHost(host: Component, state: RouteHostState): void {
  unbind(state)
  clearRouteHost(host, state)
  ;(host as any)[GEA_ROUTER_REF] = null
}

/** The router that `host` shows a page of. None before the host is in place. */
function routerOf(host: Component): Router | null {
  const router = (host as any)[GEA_ROUTER_REF] ?? host.props?.router ?? getDefaultRouter()
  return router && host.el ? router : null
}

export function updateRootRouteHost(host: Component, state: RouteHostState): void {
  const router = routerOf(host)
  const item = router && routeItem(host, state, router, 0)
  if (!item) return

  if (
    state.shown === item.component &&
    (router.layoutCount > 0 ? item.cacheKey === null || item.cacheKey === state.key : router.path === state.path)
  )
    return

  clearRouteHost(host, state)
  const el = host.el!
  while (el.firstChild) el.removeChild(el.firstChild)
  mountRouteChild(host, state, item)
  rememberRoute(state, router, item)
}

export function updateNestedRouteHost(host: Component, state: RouteHostState): void {
  const router = routerOf(host)
  const depth = (host as any)[GEA_ROUTER_DEPTH] ?? 0
  const item = router && routeItem(host, state, router, depth)
  if (!item) return

  const same =
    state.shown === item.component &&
    (depth >= router.layoutCount || item.cacheKey === null || item.cacheKey === state.key)
  if (!same) {
    clearRouteHost(host, state)
    const el = mountRouteChild(host, state, item)
    if (el) (el as any)[GEA_DOM_COMPILED_CHILD_ROOT] = true
  }
  rememberRoute(state, router, item)
}

type RouteItem = NonNullable<ReturnType<Router['getComponentAtDepth']>>

function routeItem(host: Component, state: RouteHostState, router: Router, depth: number): RouteItem | null {
  // The page was taken out of the host by something else.
  if (state.child && !host.el!.contains(getComponentElement(state.child))) clearRouteHost(host, state)

  const item = router.getComponentAtDepth(depth)
  if (!item) clearRouteHost(host, state)
  return item
}

function clearRouteHost(host: Component, state: RouteHostState): void {
  if (state.child) {
    state.child.dispose()
    state.child = null
    ;(host as any)[GEA_CHILD_COMPONENTS] = []
  }
  state.shown = state.key = null
}

/** Shows the page of `item`. Returns its element. */
function mountRouteChild(host: Component, state: RouteHostState, item: RouteItem): Element | null {
  const { component, props } = item
  if (!isClassComponent(component)) return null

  const child = new component()
  // Tracked before it mounts: if `created()` or the template throws, the host
  // still disposes what the page built.
  state.child = child
  child[GEA_PARENT_COMPONENT] = host
  const thunks: Record<string, () => any> = {}
  for (const key of Object.keys(props)) {
    const value = props[key]
    thunks[key] = () => value
  }
  child[GEA_SET_PROPS]?.(thunks)
  child.render(host.el!)
  state.shown = component
  ;(host as any)[GEA_CHILD_COMPONENTS] = [child]
  return getComponentElement(child)
}

function rememberRoute(state: RouteHostState, router: Router, item: RouteItem): void {
  state.key = item.cacheKey
  state.path = router.path
}

/** A class of components, whichever copy of the runtime it extends. */
function isClassComponent(comp: any): boolean {
  if (typeof comp !== 'function') return false
  for (let proto = comp.prototype; proto; proto = Object.getPrototypeOf(proto)) {
    if (
      proto.constructor?.name === 'Component' ||
      (typeof proto.render === 'function' &&
        (typeof proto.dispose === 'function' || typeof proto[GEA_CREATE_TEMPLATE] === 'function'))
    )
      return true
  }
  return false
}

function getComponentElement(component: any): Element | null {
  return component[GEA_ELEMENT] || component.el || null
}
