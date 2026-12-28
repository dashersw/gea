/**
 * subscribe(root, path, fn) — follow a path on a store or a component.
 *
 * The path is read through the store, and `fn` subscribes to every slot on
 * the way: `['user', 'name']` on a component follows the field `user` of the
 * component and the key `name` of the object it has. A write to either calls
 * `fn` with what the path gives then. See `slots` and `with-tracking`.
 *
 * A list follows the array at the path and the rows in it with
 * `followRows`: see `list-rows`.
 */

import type { Change } from '../store'
import { GEA_LOOSE } from './internal-symbols'
import { keptOf } from './kept'
import { describe, isArray, rawValue } from './store-helpers'
import { Tracker } from './with-tracking'

type PathInput = readonly string[]

/** Anything exposing an `observe(path, handler)` of its own, which is no store of the runtime. */
interface Observable {
  observe(path: string | readonly string[], handler: (value: unknown, changes?: Change[]) => void): () => void
}

export function foreign(x: object): x is Observable {
  return (
    typeof (x as { observe?: unknown }).observe === 'function' &&
    // A list store that keeps its fields itself is read as any store is.
    !(x as { [GEA_LOOSE]?: boolean })[GEA_LOOSE] &&
    // The props of a component can have a prop of that name: each prop is a getter.
    !describe(x, 'observe')?.get &&
    !keptOf(rawValue(x))
  )
}

/**
 * `root`'s real type at every call site is concrete (a component's `this`, a
 * nested store, ...), so it's `object` here rather than `any`. `V` is
 * supplied by the caller's own `fn`, the same way
 * `EventEmitter#on<T>(name, fn: (arg: T) => void)` lets the caller's
 * callback pin the type rather than the emitter deriving it.
 */
export function subscribe<V>(
  root: object | null | undefined,
  path: PathInput,
  fn: (v: V, changes?: Change[]) => void,
): () => void {
  if (!root) return () => {}
  if (foreign(root)) {
    return root.observe(path.length > 1 ? path : (path[0] ?? ''), fn as (value: unknown, changes?: Change[]) => void)
  }
  const read = (): V => {
    const value = readPath<V>(root, path)
    // What an array holds is part of what the path gives.
    if (isArray(value)) void value.length
    return value
  }
  const tracker = new Tracker()
  tracker.run = () => fn(tracker.read(read))
  tracker.read(read)
  return () => tracker.dispose()
}

/** Resolve a path against the root proxy; returns `undefined` on null holes.
 *
 * `V` defaults to `unknown` (not forced) — the same genuinely dynamic
 * boundary as `JSON.parse`: reading an arbitrary-length path out of an
 * arbitrary-shaped root, with no way to derive the result type structurally.
 * Callers that know what they're reading supply `V` explicitly.
 */
export function readPath<V = unknown>(root: object | null | undefined, path: readonly string[]): V {
  let v: unknown = root ?? undefined
  for (const key of path) v = (v as Record<string, unknown> | null | undefined)?.[key]
  return v as V
}
