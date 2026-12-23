import { _plain } from './compiled-lean-store'
import { GEA_PROXY_RAW, GEA_STORE_ROOT } from './symbols'
import { GEA_OBSERVE_DIRECT } from './internal-symbols'
import { GEA_DIRTY } from './dirty-symbols'
import { trackRead } from './with-tracking'
import { isClassConstructorValue } from './class-constructor'
import { hidden, rawValue, type Handler } from './store-helpers'
import { OBSERVERS, queueStoreChange, observeStore, observeDirect, type StoreObservers } from './store-observers'

type StoreState<S> = StoreObservers<S>

// Symbol properties, not `WeakMap`s keyed by the store object. See the same
// change in `compiled-lean-store`: geatsc marks any value reaching a weak-key
// position as a weak-handle ownership subject and then rejects it for carrying a
// dynamic representation, which every store value does. A non-enumerable symbol
// property has the same lifetime, stays out of `Object.keys` / `for...in` /
// `JSON.stringify`, and passes through the proxy traps' existing symbol
// short-circuit.
const _NESTED = Symbol()
const mutations = ['push', 'splice', 'shift', 'pop', 'unshift', 'sort', 'reverse']

/**
 * Nested object/array traversal INSIDE one of `S`'s own fields (e.g.
 * `store.list[0].name`): once inside a field's own substructure, the shape
 * is no longer described by `S` (a field's element/property types aren't
 * modeled recursively here) — `V` is a genuinely open per-call type at this
 * depth, kept as a type parameter rather than `any` so it's at least
 * threaded through instead of erased, but this is the one spot in this file
 * that's honestly a dynamic-JS-object-graph boundary: how deep a nested
 * value's shape goes isn't knowable without walking `S` structurally.
 */
function _wrapNested<S, V>(raw: S, state: StoreState<S>, target: V, rootProp: string): V {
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
      trackRead(raw as object, rootProp)
      const val = obj[prop]
      if (Array.isArray(obj) && typeof val === 'function' && mutations.includes(prop)) {
        return (...args: unknown[]) => {
          const before = obj.length
          // Only inserted values are unwrapped. Keep argument count intact
          // because splice(start) and splice(start, undefined) differ.
          const insert = prop === 'splice' ? 2 : prop === 'push' || prop === 'unshift' ? 0 : args.length
          for (let i = insert; i < args.length; i++) args[i] = rawValue(args[i])
          const result = Reflect.apply(Array.prototype[prop], obj, args)
          const after = obj.length
          const start = args[0] as number
          // Nested edits can reach another getter through a shared row.
          // Structural hints are valid only on the backing array itself.
          if (obj !== (raw as Record<string, unknown>)[rootProp]) {
            queueStoreChange(state, rootProp, {})
          } else if (prop === 'push') {
            queueStoreChange(
              state,
              rootProp,
              after > before ? { type: 'append', start: before, count: after - before } : {},
            )
          } else if (prop === 'pop' || prop === 'shift') {
            queueStoreChange(
              state,
              rootProp,
              after < before ? { type: 'remove', start: prop === 'pop' ? after : 0, count: 1 } : {},
            )
          } else if (prop === 'splice' && after < before && args.length <= 2 && Number.isInteger(start)) {
            // A net decrease alone doesn't rule out a replacement.
            queueStoreChange(state, rootProp, {
              type: 'remove',
              start: start < 0 ? Math.max(before + start, 0) : start,
              count: before - after,
            })
          } else queueStoreChange(state, rootProp, { type: 'reorder' })
          return result
        }
      }
      return _plain(val) ? _wrapNested(raw, state, val, rootProp) : val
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
        if (Number.isInteger(idx) && obj === (raw as Record<string, unknown>)[rootProp]) {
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

function isGetter(self: object, prop: string): boolean {
  const proto = Object.getPrototypeOf(self)
  if (!proto || proto === Object.prototype) return false
  const descriptor = Object.getOwnPropertyDescriptor(proto, prop)
  return descriptor ? !!descriptor.get : isGetter(proto, prop)
}

export class CompiledStore<S extends Record<string, any> = Record<string, any>> {
  constructor() {
    const state: StoreState<S> = { target: this as unknown as S }
    hidden(this, OBSERVERS, state)
    const proxy = new Proxy(this as unknown as S, {
      get(target: S, prop: string | symbol, receiver: object) {
        if (prop === GEA_PROXY_RAW) return target
        if (typeof prop === 'symbol') return (target as Record<symbol, unknown>)[prop]
        trackRead(target, prop)
        const value = target[prop as keyof S]
        if (typeof value === 'function') {
          if (isClassConstructorValue(value)) return value
          return (value as (...args: unknown[]) => unknown).bind(receiver)
        }
        return _plain(value) ? _wrapNested(target, state, value, prop) : value
      },
      set(target: S, prop: string | symbol, value: unknown) {
        if (typeof prop === 'symbol') {
          ;(target as Record<symbol, unknown>)[prop] = value
          return true
        }
        value = rawValue(value)
        const old = target[prop as keyof S]
        if (old === value && prop in target) {
          if (Array.isArray(value)) queueStoreChange(state, prop, undefined, old, value)
          return true
        }
        if (old && typeof old === 'object') delete (old as Record<symbol, unknown>)[_NESTED]
        ;(target as Record<string, unknown>)[prop] = value
        const direct = state.direct?.[prop]
        if (direct) for (const h of direct) h(value as S[keyof S])
        queueStoreChange(state, prop, undefined, old, value)
        return true
      },
    })
    ;(this as unknown as Record<symbol, unknown>)[GEA_STORE_ROOT] = proxy
    return proxy as unknown as this
  }

  observe(pathOrProp: string | readonly string[], handler: Handler<S>, internal?: symbol): () => void {
    return observeStore(this as unknown as S, pathOrProp, handler, internal, isGetter)
  }

  [GEA_OBSERVE_DIRECT](prop: string, handler: (value: S[keyof S]) => void): () => void {
    return observeDirect(this as unknown as S, prop, handler)
  }
}

export default CompiledStore
