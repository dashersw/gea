/**
 * withTracking(disposer, root, fn) — lexical reactivity scope.
 *
 * Tracks (storeRoot, prop) tuples so the effect can subscribe on the real
 * store that owns each accessed property — not the `root` param (which for
 * fn components is a props-thunks proxy with no observe()).
 *
 * Scope is strictly lexical: `_active` is null outside of withTracking; store
 * proxy traps are a no-op in that case (zero ambient cost).
 *
 * Perf path: after 2 consecutive runs produce the SAME dep set, the effect
 * enters "locked" mode and subsequent re-runs skip the scope/tracking
 * entirely — `run` becomes a bare `fn()` call. Most reactive bindings in
 * keyed-list rows (e.g. `store.selected === item.id ? 'danger' : ''`)
 * read a fixed (store, item) pair every time, so this is the common case.
 * The 1000-effect fire on 04_select1k drops from "1000 scope allocations +
 * 1000 dep comparisons" to "1000 plain function calls".
 */

import type { Disposer } from './disposer'
import { activeBatch } from './store-observers'
import { subscribe } from './subscribe'

// Keep one flat scope per binding. Even slots hold the observed object,
// odd slots its property. The common single read needs only one array.
type Reads = (object | string)[]
let active: Reads | null = null

export function trackRead(storeRoot: object, prop: string | symbol): void {
  const reads = active
  if (!reads || typeof prop !== 'string') return
  for (let i = 0; i < reads.length; i += 2) {
    if (reads[i] === storeRoot && reads[i + 1] === prop) return
  }
  reads.push(storeRoot, prop)
}

/** Test helper — no-op; real Store reads fire trackRead through the proxy. */
export function trackPath(_path: readonly string[]): void {
  /* no-op */
}

function scope<T>(fn: () => T, reads: Reads | null): T {
  const outer = active
  active = reads
  try {
    return fn()
  } finally {
    active = outer
  }
  return undefined as T
}

export function untrack<T>(fn: () => T): T {
  return scope(fn, null)
}

export function withTracking(disposer: Disposer, root: object, fn: () => void, staticDeps = false): void {
  const offs: Array<() => void> = []
  let previous: Reads | undefined
  let stable = 0
  let lastBatch = 0
  const clear = () => {
    for (const off of offs) off()
    offs.length = 0
  }
  // A row replacement can notify its own subscribers during reconciliation.
  // Those callbacks carry no store records and must always see the new row.
  const run = (_?: unknown, changes?: unknown): void => {
    if (changes && activeBatch && lastBatch === activeBatch) return
    lastBatch = changes ? activeBatch : 0
    if (stable >= 2) return fn()
    const reads: Reads = []
    try {
      scope(fn, reads)
    } finally {
      if (previous?.length === reads.length && reads.every((entry, i) => entry === previous![i])) stable++
      else {
        stable = staticDeps ? 2 : 0
        clear()
        for (let i = 0; i < reads.length; i += 2) {
          offs.push(subscribe((reads[i] as object) ?? root, [reads[i + 1] as string], run))
        }
      }
      previous = stable < 2 ? reads : undefined
    }
  }
  run()
  disposer.add(clear)
}
