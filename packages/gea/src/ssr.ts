/**
 * SSR bridge surface — consumed by `@geajs/ssr` via the `@geajs/core/ssr` subpath.
 * App code should import from `@geajs/core`, not this module.
 */
import { Store } from './store'
import { GEA_ROOT_PROXY_HANDLER_FACTORY } from './runtime/internal-symbols'
import { keptOf, type Kept } from './runtime/kept'
import { links } from './runtime/links'
import { keep } from './runtime/slots'

export { resetUidCounter, setUidProvider, clearUidProvider } from './uid'
export { isClassConstructorValue } from './runtime/class-constructor'
export { samePathParts } from './store'

/** The descriptor of `prop` of `obj`, wherever on its prototype chain it is. */
export function findPropertyDescriptor(obj: any, prop: string): PropertyDescriptor | undefined {
  for (let o: any = obj; o; o = Object.getPrototypeOf(o)) {
    const d = Object.getOwnPropertyDescriptor(o, prop)
    if (d) return d
  }
}

// The traps a store has in a browser, for the store whose instance is `t`:
// the traps of a server answer with them where a request has nothing of its
// own for a field.
// They are the record of the store: see `kept`.
function trapsOf(t: object): Kept {
  const k = keptOf(t) ?? keep(t, 2)
  k.proxy ??= t
  return k
}

export function rootGetValue(t: any, prop: string | symbol, receiver: any): any {
  return trapsOf(t).get!(t, prop, receiver ?? t)
}

export function rootSetValue(t: any, prop: string | symbol, value: any, receiver?: any): boolean {
  const traps = trapsOf(t)
  return traps.set!(t, prop, value, receiver ?? traps.proxy)
}

export function rootDeleteProperty(t: any, prop: string | symbol): boolean {
  return trapsOf(t).deleteProperty!(t, prop)
}

function getRootProxyHandlerFactoryForSSR(): RootProxyHandlerFactory | null {
  return links.rootTraps ?? null
}

function setRootProxyHandlerFactoryForSSR(factory: RootProxyHandlerFactory | null): void {
  links.rootTraps = factory ?? undefined
}
export { GEA_ROOT_PROXY_HANDLER_FACTORY }

export type RootProxyHandlerFactory = () => ProxyHandler<any>

let installedRootProxyHandlerBridge = false

function installRootProxyHandlerBridge(): void {
  if (installedRootProxyHandlerBridge) return
  installedRootProxyHandlerBridge = true
  Object.defineProperty(Store, GEA_ROOT_PROXY_HANDLER_FACTORY, {
    configurable: true,
    get: getRootProxyHandlerFactoryForSSR,
    set: setRootProxyHandlerFactoryForSSR,
  })
}

installRootProxyHandlerBridge()

export function getRootProxyHandlerFactory(): RootProxyHandlerFactory | null {
  return getRootProxyHandlerFactoryForSSR()
}

export function setRootProxyHandlerFactory(factory: RootProxyHandlerFactory | null): void {
  setRootProxyHandlerFactoryForSSR(factory)
}
