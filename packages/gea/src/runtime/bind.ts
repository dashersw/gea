/**
 * bind(disposer, root, pathOrGetter, apply) — single wire-up primitive for
 * every reactive-* helper. All the reactive-attr/bool/class/style/value/text
 * wrappers share this shape: compute the value, write it via `apply`, and
 * re-run on source change.
 *
 * Either way it is one binding that follows what it reads: see
 * `with-tracking`. A static path (string[]) is read with `readPath`, a
 * getter is called. One that throws while the page is being updated
 * (`store.user.name` once `user` is null) shows nothing, as `undefined`
 * would, and is read again when what it read changes.
 *
 * The binding holds what it reads and what it writes to: no function is
 * made for it here.
 *
 * (Keep per-binding withTracking: batching into one effect per row WOULD
 * reduce allocation overhead on 01_run1k / 09_clear1k but triggers every
 * binding in the row on every fire, regressing 04_select1k catastrophically
 * when one store key change cascades through N applies that didn't actually
 * depend on it. Per-dep subscription is the right granularity for updates.)
 */

import type { Disposer } from './disposer'
import { readPath } from './subscribe'
import { begin, Tracker } from './with-tracking'

function show(binding: Tracker): void {
  const get = binding.get!
  const apply = binding.apply!
  let value: unknown
  try {
    value = typeof get === 'function' ? get() : readPath(binding.root, get)
  } catch (error) {
    // An expression that throws has no value. The binding shows nothing
    // until it has one again; the error goes where the binding sends it.
    apply(undefined)
    throw error
  }
  apply(value)
}

/**
 * `root` is `object`, not `any`: every call site hands in a concrete
 * component/store `this` (see `subscribe.ts`'s doc comment — the same
 * reasoning applies here, one level up).
 */
export function bind(
  disposer: Disposer,
  root: object,
  pathOrGetter: readonly string[] | (() => unknown),
  apply: (v: unknown) => void,
): void {
  begin(disposer, new Tracker(show, root, pathOrGetter, apply))
}
