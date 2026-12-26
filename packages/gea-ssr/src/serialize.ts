import { uneval } from 'devalue'
import type { StoreRegistry } from './types'
import { STORE_IMPL_OWN_KEYS } from './types'

/**
 * Extract serializable data from a store, filtering functions and Store implementation fields.
 */
function extractStoreData(store: object): Record<string, unknown> {
  const data: Record<string, unknown> = {}
  for (const key of Object.keys(store)) {
    if (key === 'constructor' || key === '__proto__' || STORE_IMPL_OWN_KEYS.has(key)) continue
    const value: unknown = Reflect.get(store, key)
    if (typeof value === 'function') continue
    data[key] = value
  }
  return data
}

/**
 * Copy plain objects, arrays, Maps and Sets without their symbol keys. The list
 * runtime marks store items with symbols, and devalue rejects those objects.
 * `copies` keeps repeated and circular references pointing at the same copy.
 */
function withoutSymbolKeys(value: unknown, copies: Map<object, unknown>): unknown {
  if (typeof value !== 'object' || value === null) return value
  if (copies.has(value)) return copies.get(value)
  if (Array.isArray(value)) {
    const copy: unknown[] = new Array(value.length)
    copies.set(value, copy)
    // forEach skips holes, so sparse arrays stay sparse
    value.forEach((item, i) => {
      copy[i] = withoutSymbolKeys(item, copies)
    })
    return copy
  }
  if (value instanceof Map) {
    const copy = new Map<unknown, unknown>()
    copies.set(value, copy)
    for (const [k, v] of value) copy.set(withoutSymbolKeys(k, copies), withoutSymbolKeys(v, copies))
    return copy
  }
  if (value instanceof Set) {
    const copy = new Set<unknown>()
    copies.set(value, copy)
    for (const item of value) copy.add(withoutSymbolKeys(item, copies))
    return copy
  }
  const proto: unknown = Object.getPrototypeOf(value)
  if (proto !== null && Object.getPrototypeOf(proto) !== null) return value
  const copy: object = Object.create(proto === null ? null : Object.prototype)
  copies.set(value, copy)
  for (const key of Object.keys(value)) {
    // Define instead of assign, so a `__proto__` key still reaches devalue, which rejects it
    Object.defineProperty(copy, key, {
      value: withoutSymbolKeys(Reflect.get(value, key), copies),
      configurable: true,
      enumerable: true,
      writable: true,
    })
  }
  return copy
}

/**
 * Serialize all registered stores into a JavaScript expression string.
 * Uses devalue.uneval() which:
 * - Produces self-contained JS (no parse step needed on client)
 * - Preserves Date, Map, Set, BigInt, RegExp, URL
 * - Handles circular/repeated references
 * - Escapes </script> for safe embedding in HTML
 */
export function serializeStores(stores: object[], registry: StoreRegistry): string {
  const state: Record<string, Record<string, unknown>> = {}
  for (const [name, store] of Object.entries(registry)) {
    if (!stores.includes(store)) continue
    state[name] = extractStoreData(store)
  }
  return uneval(withoutSymbolKeys(state, new Map()))
}
