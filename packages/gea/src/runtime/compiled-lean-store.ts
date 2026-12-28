import { GEA_PROXY_RAW } from './symbols'
import { GEA_OBSERVE_DIRECT } from './internal-symbols'
import { keptOf } from './kept'
import { rawValue, type Handler } from './store-helpers'
import { links, missing } from './links'
import { PAGE } from './page'
import { flushStore, listen, unlisten } from './slots'
import { rootOf, storeSet } from './values'

// A store or a component the compiler wrote out. The store as the
// application has it is the one value of the instance: its fields are slots
// like the keys of any object, read and written through the same traps as
// the value of a plain object. See `values`.

// See `page`: the compiler puts the answer in place of the name, so it is named where it is asked.
declare const __GEA_OBSERVE__: unknown

function noop(): void {}

/**
 * The store or component `self` is disposed of: nothing below its fields is
 * followed for its observers, until something observes it again.
 */
export function leanGone(self: object): void {
  if (typeof __GEA_OBSERVE__ === 'undefined' || !!__GEA_OBSERVE__) keptOf(self)?.watch?.sleep()
}

/**
 * Browser fallback for the tracked-proxy plain-value v1 contract. The embedded
 * compiler replaces this exact exported coordinate with its native predicate.
 * V1 assumes pristine builtins and ordinary Gea values (including Gea-owned,
 * non-revoked proxies); monkey-patched prototypes and custom/revoked proxies
 * are outside the contract.
 */
export function _plain<V>(v: V): boolean {
  if (!v || typeof v !== 'object') return false
  const p = Object.getPrototypeOf(v)
  return p === Object.prototype || p === null || Array.isArray(v)
}

/**
 * A simple field assignment never exposes the row to user code. Write each
 * row itself and tell whoever reads that field of it, without a value of the
 * store for every row in between.
 */
export function assignLeanRows<S>(
  _store: S,
  _root: string,
  list: Record<PropertyKey, unknown>[],
  field: string,
  value: unknown,
  statement?: boolean,
): void {
  const rows = rawValue(list)
  const each = list.forEach
  // An object as the value is taken by each row through the store.
  if (rows === list || each !== Array.prototype.forEach || (value && typeof value === 'object')) {
    return Reflect.apply(each, list, [
      (row: Record<string, unknown>) => {
        row[field] = value
        if (!statement) return value
      },
    ])
  }
  value = rawValue(value)
  rows.forEach((row, i) => {
    if (!_plain(row) || Array.isArray(row) || row[GEA_PROXY_RAW] || !Object.isExtensible(row)) {
      list[i][field] = value
      return
    }
    if (row[field] !== value) storeSet(row, field, value)
  })
}

/**
 * `handler` follows `path` of the store or component `self`: `observe` as
 * the application calls it, and as a binding of the runtime does, which
 * names itself with `internal`.
 *
 * It is a part of the runtime that a build takes only where something calls
 * `observe`: the compiler links it in for a module that names it, and the
 * `Store` class brings it itself. See `watch-link`.
 */
export function observeStore<S>(
  self: S | null | undefined,
  path: string | readonly string[],
  handler: Handler<S>,
  internal?: symbol,
): () => void {
  return (PAGE ? links.observe! : (links.observe ?? missing('observe')))(
    self as object,
    path,
    handler as (value: unknown) => void,
    internal,
  )
}

/**
 * Run `fn`. What it writes to the store `self`, and to any object, array,
 * Map, Set or Date, tells no one. What the observers of the store were not
 * told yet, of writes made before, is dropped with it.
 */
export function silentStore(self: object | null | undefined, fn: () => void): void {
  ;(PAGE ? links.silent! : (links.silent ?? missing('silent')))(self, fn)
}

export { flushStore }

/**
 * `handler` is called at every write to the field `prop` of `root`, with the
 * new value, as the write is made. Returns how to stop it, or nothing where
 * `root` is not a store or a component that can be heard so: the caller
 * subscribes as any reader does then.
 *
 * Only a list that marks the row a field names uses it, so only a build with
 * such a list carries it.
 */
export function observeDirect(
  root: object | null | undefined,
  prop: string,
  handler: (value: any) => void,
): (() => void) | undefined {
  // A list store that keeps its fields itself hears its own writes.
  const own = root && (root as { [GEA_OBSERVE_DIRECT]?: Direct })[GEA_OBSERVE_DIRECT]
  if (own) return own.call(root, prop, handler)
  // The store can be reached through an object that passes reads on to it.
  const k = root && keptOf(root)
  if (!k || !k.root) return
  const sub = { run: noop, direct: true, now: (w: { value?: unknown }) => handler(w.value) }
  listen(k, prop, sub)
  return () => unlisten(k, prop, sub)
}

type Direct = (prop: string, handler: (value: any) => void) => () => void

/** The store or component `raw` as the application has it. */
export function createLeanProxy<S extends object>(raw: S): S {
  return rootOf(raw, 1)
}

export { observeStore as leanObserve }

export class CompiledLeanStore<S extends Record<string, any> = Record<string, any>> {
  /** `kind`: see `rootOf`. */
  constructor(kind = 1) {
    return rootOf(this, kind)
  }

  observe(pathOrProp: string | readonly string[], handler: Handler<S>, internal?: symbol): () => void {
    return observeStore(this as unknown as S, pathOrProp, handler, internal)
  }

  /** Run `fn`: what it writes tells no one. */
  silent(fn: () => void): void {
    silentStore(this, fn)
  }

  /** Call the observers of this store, and run every binding that was told of a change, now. */
  flushSync(): void {
    flushStore(this)
  }
}

export default CompiledLeanStore
