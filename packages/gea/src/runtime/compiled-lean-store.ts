import { GEA_PROXY_RAW } from './symbols'
import { GEA_OBSERVE_DIRECT } from './internal-symbols'
import { GEA_DIRTY } from './dirty-symbols'
import { trackRead } from './with-tracking'
import { isClassConstructorValue } from './class-constructor'
import { hidden, rawValue, type Handler } from './store-helpers'
import { OBSERVERS, queueStoreChange, observeStore, observeDirect, type StoreObservers } from './store-observers'

type LeanState<S> = StoreObservers<S>

// Private state and the nested-proxy cache hang off the object itself under a
// non-enumerable symbol, rather than living in a `WeakMap` keyed by it. geatsc
// marks every value that reaches a weak-container key as a weak-handle
// ownership subject and then rejects it for having a dynamic carrier ("Weak-handle
// ownership subject ... reached unsupported callable, dynamic, or mixed carrier
// dynamic:declared-dynamic") — and the store's values are dynamic by nature, so
// there is no type that satisfies it. A symbol property has the same lifetime as
// the WeakMap entry (it dies with the object), is invisible to `Object.keys`,
// `for...in` and `JSON.stringify`, and reaches the raw target through the proxy's
// existing symbol pass-through in both traps.
const _NESTED = Symbol()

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
 * A simple field assignment never exposes the row to user code. The array
 * is already tracked under the root property. Publish the same changes as
 * the nested write trap without wrapping every record in between.
 */
export function assignLeanRows<S>(
  store: S,
  root: string,
  list: Record<PropertyKey, unknown>[],
  field: string,
  value: unknown,
  statement?: boolean,
): void {
  const state = (store as Record<symbol, LeanState<S>>)[OBSERVERS]
  const rows = rawValue(list)
  const each = list.forEach
  if (!state || rows === list || each !== Array.prototype.forEach) {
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
    const previousValue = row[field]
    if (previousValue === value) return
    row[field] = value
    row[GEA_DIRTY] = true
    queueStoreChange(state, root, { row, field, previousValue, newValue: value })
  })
}

/**
 * Nested nested-object/array traversal INSIDE one of `S`'s own fields (e.g.
 * `store.list[0].name`): once inside a field's own substructure, the shape
 * is no longer described by `S` (a field's element/property types aren't
 * modeled recursively here) — `V` is a genuinely open per-call type at this
 * depth, kept as a type parameter rather than `any` so it's at least
 * threaded through instead of erased, but this is the one spot in this file
 * that's honestly a dynamic-JS-object-graph boundary: how deep a nested
 * value's shape goes isn't knowable without walking `S` structurally.
 */
function _wrap<S, V>(state: LeanState<S>, target: V, rootProp: string): V {
  // The two get traps already checked the value before calling this helper.
  const targetObj = target as unknown as Record<PropertyKey, unknown>
  let perTarget: Map<string, unknown> | undefined = (targetObj as unknown as Record<symbol, Map<string, unknown>>)[
    _NESTED
  ]
  const cached = perTarget?.get(rootProp)
  if (cached) return cached as V
  const proxy = new Proxy(targetObj, {
    get(obj, prop) {
      if (prop === GEA_PROXY_RAW) return obj
      if (typeof prop === 'symbol') return obj[prop]
      trackRead(state.target as object, rootProp)
      const value = obj[prop]
      if (prop === 'push' && Array.isArray(obj) && typeof value === 'function') {
        return (...items: unknown[]) => {
          const start = (obj as unknown[]).length
          const result = Array.prototype.push.apply(obj, items.map(rawValue))
          if ((obj as unknown[]).length > start) {
            queueStoreChange(state, rootProp, { type: 'append', start, count: (obj as unknown[]).length - start })
          }
          return result
        }
      }
      return _plain(value) ? _wrap(state, value, rootProp) : value
    },
    set(obj, prop, value) {
      if (typeof prop === 'symbol') {
        obj[prop] = value
        return true
      }
      value = rawValue(value)
      const old = obj[prop]
      if (old === value) return true
      obj[prop] = value
      const array = Array.isArray(obj)
      if (array) {
        if (value && typeof value === 'object') (value as Record<symbol, unknown>)[GEA_DIRTY] = true
        const idx = +prop
        if (Number.isInteger(idx)) {
          queueStoreChange(state, rootProp, { aipu: true, arix: idx, previousValue: old, newValue: value })
          return true
        }
      } else {
        ;(obj as Record<symbol, unknown>)[GEA_DIRTY] = true
      }
      queueStoreChange(state, rootProp, {
        row: array ? undefined : obj,
        field: prop,
        previousValue: old,
        newValue: value,
      })
      return true
    },
    deleteProperty(obj, prop) {
      if (typeof prop === 'symbol') {
        delete obj[prop]
        return true
      }
      const old = obj[prop]
      delete obj[prop]
      if (!Array.isArray(obj)) (obj as Record<symbol, unknown>)[GEA_DIRTY] = true
      queueStoreChange(state, rootProp, { previousValue: old, type: 'delete' })
      return true
    },
  })
  if (!perTarget) {
    perTarget = new Map()
    hidden(targetObj, _NESTED, perTarget)
  }
  perTarget.set(rootProp, proxy)
  return proxy as V
}

export function createLeanProxy<S extends object>(raw: S): S {
  const state: LeanState<S> = {}
  hidden(raw, OBSERVERS, state)
  // The trap parameters are spelled out rather than left to `ProxyHandler<T>`'s
  // contextual typing. geatsc plans a parameter from its OWN declaration, so an
  // unannotated trap formal seals no carrier at all (`representation-plan
  // coverage gap for Parameter`) even though the checker knows the contextual
  // type. `receiver` is `object`, not `any`/`unknown` — per the Proxy spec it's
  // always the object the property access was initiated on (the proxy itself,
  // or a subclass instance), never a primitive. `prop`/`value` stay as the
  // genuinely dynamic boundary (whatever the app read or wrote); those are
  // narrowed before use below.
  const proxy = new Proxy(raw, {
    get(target: S, prop: string | symbol, receiver: object) {
      if (prop === GEA_PROXY_RAW) return target
      if (typeof prop === 'symbol') return (target as Record<symbol, unknown>)[prop]
      trackRead(receiver ?? target, prop)
      const value = target[prop as keyof S]
      if (typeof value === 'function') {
        if (isClassConstructorValue(value)) return value
        return (value as (...args: unknown[]) => unknown).bind(receiver)
      }
      return _plain(value) ? _wrap(state, value, prop) : value
    },
    set(target: S, prop: string | symbol, value: unknown) {
      if (typeof prop === 'symbol') {
        ;(target as Record<symbol, unknown>)[prop] = value
        return true
      }
      value = rawValue(value)
      if (Array.isArray(value)) value = value.map(rawValue)
      const old = target[prop as keyof S]
      if (old === value && prop in target) return true
      if (old && typeof old === 'object') delete (old as Record<symbol, unknown>)[_NESTED]
      ;(target as Record<string, unknown>)[prop] = value
      const direct = state.direct?.[prop]
      if (direct) for (const h of direct) h(value as S[keyof S])
      queueStoreChange(state, prop, undefined, old, value)
      return true
    },
  })
  state.target = proxy
  return proxy
}

export { observeStore as leanObserve, observeDirect as leanObserveDirect }

export class CompiledLeanStore<S extends Record<string, any> = Record<string, any>> {
  constructor() {
    return createLeanProxy(this as unknown as S) as unknown as this
  }

  observe(pathOrProp: string | readonly string[], handler: Handler<S>, internal?: symbol): () => void {
    return observeStore(this as unknown as S, pathOrProp, handler, internal)
  }

  [GEA_OBSERVE_DIRECT](prop: string, handler: (value: S[keyof S]) => void): () => void {
    return observeDirect(this as unknown as S, prop, handler)
  }
}

export default CompiledLeanStore
