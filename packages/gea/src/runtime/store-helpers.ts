import type { Change } from '../store'
import { GEA_PROXY_RAW } from './symbols'

/** One subscription table covers all fields of the concrete store S. */
export type Handler<S> = (value: S[keyof S], changes: Change[]) => void

/** Unwrap a proxy value to its raw target, preserving whatever type it was. */
export function rawValue<V>(v: V): V {
  const rawTarget = v && (v as unknown as Record<symbol, unknown>)[GEA_PROXY_RAW]
  return (rawTarget as V) || v
}

export function fireBucket<S>(bucket: Set<Handler<S>>, value: S[keyof S], changes: Change[]): void {
  if (bucket.size === 0) return
  if (bucket.size === 1) {
    for (const h of bucket) {
      h(value, changes)
      return
    }
  }
  const snapshot: Handler<S>[] = []
  for (const h of bucket) snapshot.push(h)
  for (let i = 0; i < snapshot.length; i++) {
    try {
      snapshot[i](value, changes)
    } catch {
      /* isolate sibling observers */
    }
  }
}
