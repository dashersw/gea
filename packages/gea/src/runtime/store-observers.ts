import { GEA_GETTER_DEPS } from './internal-symbols'
import { fireBucket, type Handler } from './store-helpers'
import type { Change } from '../store'

// The proxy and its target see the same non-enumerable state.
export const OBSERVERS = Symbol('gea.store.priv')
function noop() {}
type GetterBucket<S> = Set<Handler<S>> & { deps?: string[]; public: number }

export interface StoreObservers<S> {
  target?: S
  fields?: Record<string, Set<Handler<S>>>
  root?: Set<Handler<S>>
  derived?: Map<string, GetterBucket<S>>
  direct?: Record<string, Set<(value: S[keyof S]) => void>>
  pending?: Map<string, Change[]> & { nested?: boolean }
}

// A tracked expression may read both a field and several getters of it.
// Its first callback sees all synchronous writes. Only tracked expressions
// use the revision; public handlers still run for every subscribed path.
// Keeping a number on each effect avoids retaining the last change record.
let revision = 0
export let activeBatch = 0

function flush<S>(state: StoreObservers<S>) {
  const target = state.target!
  const pending = state.pending!
  state.pending = undefined
  const all: Change[] = []
  activeBatch = ++revision
  try {
    pending.forEach((changes, prop) => {
      if (state.root || state.derived) for (const change of changes) all.push(change)
      const bucket = state.fields?.[prop]
      if (bucket?.size) fireBucket(bucket, target[prop as keyof S], changes)
    })
    if (state.root) fireBucket(state.root, target as S[keyof S], all)
    state.derived?.forEach((bucket, prop) => {
      if (
        !bucket.size ||
        (!pending.nested && !bucket.public && bucket.deps && !bucket.deps.some((key) => pending.has(key)))
      )
        return
      let value: S[keyof S]
      try {
        value = target[prop as keyof S]
      } catch {
        return
      }
      fireBucket(bucket, value, all)
    })
  } finally {
    activeBatch = 0
  }
}

export function queueStoreChange<S>(
  state: StoreObservers<S>,
  prop: string,
  change?: Partial<Change>,
  previousValue?: unknown,
  newValue?: unknown,
) {
  if (!state.fields?.[prop]?.size && !state.root?.size && !state.derived?.size) return
  const rec = (change ?? { previousValue, newValue }) as Change
  rec.prop = prop
  rec.pathParts = [prop]
  rec.type ??= 'update'
  rec.target = state.target
  if (!state.pending) {
    state.pending = new Map()
    queueMicrotask(() => flush(state))
  }
  // The same row can be reachable through a getter and a backing array.
  // Only top-level assignments have an unambiguous source.
  if (change) state.pending.nested = true
  const arr = state.pending.get(prop)
  if (arr) arr.push(rec)
  else state.pending.set(prop, [rec])
}

function listen<T>(set: Set<T>, fn: T): () => void {
  set.add(fn)
  return set.delete.bind(set, fn)
}

export function observeStore<S>(
  self: S | null | undefined,
  path: string | readonly string[],
  handler: Handler<S>,
  internal?: symbol,
  isGetter?: (self: object, prop: string) => boolean,
): () => void {
  const state = (self as Record<symbol, StoreObservers<S>> | null)?.[OBSERVERS]
  if (!state) return noop
  if (!path.length) return listen((state.root ??= new Set()), handler)
  let prop: string
  if (typeof path === 'string') prop = path
  else {
    prop = path[0]
    if (!prop && !isGetter) return noop
    if (path.length > 1) {
      const tail = path.slice(1)
      const fn = handler
      handler = (value, changes) => {
        let next: unknown = value
        for (const part of tail) {
          if (next == null) return
          next = (next as Record<string, unknown>)[part]
        }
        fn(next as S[keyof S], changes)
      }
    }
  }
  if (Object.prototype.hasOwnProperty.call(self, prop) || (isGetter && !isGetter(self as object, prop)))
    return listen(((state.fields ??= Object.create(null))[prop] ??= new Set()), handler)
  const derived = (state.derived ??= new Map())
  let bucket = derived.get(prop)
  if (!bucket) {
    bucket = new Set() as GetterBucket<S>
    derived.set(prop, bucket)
    const type = Object.getPrototypeOf(self!)?.constructor
    bucket.deps = Object.getOwnPropertyDescriptor(type ?? Object, GEA_GETTER_DEPS)?.value[prop]
    bucket.public = 0
  }
  const external = internal !== GEA_GETTER_DEPS
  if (external && !bucket.has(handler)) bucket.public++
  bucket.add(handler)
  return () => {
    if (!bucket.delete(handler)) return
    if (external) bucket.public--
    if (!bucket.size) {
      // A Map iteration revisits a removed key when it is added again.
      // Detach only when the last consumer leaves during a notification.
      if (activeBatch) state.derived = new Map(state.derived)
      state.derived!.delete(prop)
    }
  }
}

export function observeDirect<S>(
  self: S | null | undefined,
  prop: string,
  handler: (value: S[keyof S]) => void,
): () => void {
  const state = (self as Record<symbol, StoreObservers<S>> | null)?.[OBSERVERS]
  if (!state) return noop
  return listen(((state.direct ??= Object.create(null))[prop] ??= new Set()), handler)
}
