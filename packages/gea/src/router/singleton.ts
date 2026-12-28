import { Router } from './router'
import { getSSRRouterResolver } from './context'
import type { RouteMap, RouterOptions } from './types'

export function createRouter<T extends RouteMap>(routes: T, options?: RouterOptions): Router<T> {
  return new Router<T>(routes, options)
}

let defaultSingleton: Router | undefined

/** The router of the request that a server renders, or the one of the page. */
function current(): object {
  return getSSRRouterResolver()?.() || (defaultSingleton ??= new Router())
}

/** Lazily-created singleton router — only instantiated on first access so
 *  projects that don't use the router pay zero cost. */
export const router: Router = new Proxy({} as Router, {
  get(_target, prop, receiver) {
    return Reflect.get(current(), prop, receiver)
  },
  set(_target, prop, value) {
    return Reflect.set(current(), prop, value)
  },
})
