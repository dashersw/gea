import { linkSilent } from './silent'
import { linkMethods } from './array-methods'
import { linkClosed } from './closed'
import { linkHeld } from './held-objects'
import { linkKeys } from './key-traps'
import { GEA_ROW_LIST } from './internal-symbols'
import { links } from './links'
import { PAGE } from './page'
import { recordOf } from './slots'
import { subscribe } from './subscribe'
import { GEA_PROXY_RAW } from './symbols'
import { watching } from './watch'

// `store.observe(path, handler)` for the stores and components the compiler
// writes out. They reach it through `links`, so that a build with nothing
// that calls `observe` does not carry it: the compiler has a module that
// names `observe` call `linkObserve` before anything else in it runs.

/**
 * `handler` follows `path` of the store or component `self`. A binding of the
 * runtime names itself with `internal`: a list follows the array and its
 * rows, any other one follows what is read on the way. Without it, the
 * handler is one of the application: see `watch`.
 */
function observe(
  self: object | null | undefined,
  path: string | readonly string[],
  handler: (value: unknown) => void,
  internal?: symbol,
): () => void {
  const k = recordOf(self)
  if (!k) return () => {}
  // A list is written out by the compiler.
  if (!PAGE && (internal === GEA_PROXY_RAW || internal === GEA_ROW_LIST)) return links.rows!(k.proxy!, path, handler)
  if (internal !== undefined) return subscribe(k.proxy!, typeof path === 'string' ? [path] : path, handler)
  return watching(k).observe(path, handler)
}

/** The stores and components the compiler writes out can be observed from now on. */
export function linkObserve(): void {
  links.observe = observe
}

/**
 * Every part of the runtime that a build carries only where the page can
 * need it: see `links`. What is not written out by the compiler, the `Store`
 * class and a page without a build, has them all.
 */
export function linkAll(): void {
  linkObserve()
  linkMethods()
  linkKeys()
  linkHeld()
  linkClosed()
  linkSilent()
}
