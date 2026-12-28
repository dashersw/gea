/**
 * Per-item observable for keyed-list rows that have item-rooted reactive
 * bindings NOT extractable into patchRow (e.g., destructured item params,
 * reactive getters referencing `item` inside createItem). Each row gets
 * one `ItemObservable` and one Proxy wrapping it so that a binding that
 * reads the row depends on which item the row shows.
 *
 * Which item a row shows is a slot like any other. The observable is its
 * own record with that one slot: see `kept`. A binding that reads the row
 * through `readItem` or the proxy subscribes to it, and to the keys of the
 * item that it reads, through the value the stores hand out for the item:
 * see `slots`.
 *
 * Elided at the keyed-list level when `cfg.noItemProxy` is true — the
 * compiler sets that flag when it proves createItem has no such bindings.
 */
import { GEA_PROXY_RAW } from '../../symbols'
import type { Kept, Subs } from '../kept'
import { ALL, listen, tell, unlisten } from '../slots'
import { extensible, rawValue } from '../store-helpers'
import { handOut } from '../values'
import { track } from '../with-tracking'
import type { ItemObservable } from './types'

// See `page`: the compiler puts the answer in place of the name, so it is named where it is asked.
declare const __GEA_WRITES__: unknown

class ItemObs<T> implements ItemObservable<T> {
  current: T
  // The object behind `current` when its readers were last told.
  _was: unknown
  // What a store hands out for `current`, kept between reads: see `readItem`.
  _out: T | undefined
  /** Who reads which item the row shows. */
  declare all?: Subs
  constructor(initial: T, was: unknown, out?: T) {
    this.current = initial
    this._was = was
    this._out = out
  }

  /**
   * The row shows `current` now. Its readers are told when that is another
   * item than before: what is written to the item they follow themselves.
   * `was`: the object behind `current`, when the caller has it.
   */
  _fire(was: unknown = rawValue(this.current)): void {
    const old = this._was
    if (was === old) return
    this._was = was
    this._out = undefined
    if (this.all) {
      tell(
        this as unknown as Kept,
        ALL,
        typeof __GEA_WRITES__ === 'undefined' || !!__GEA_WRITES__
          ? { obj: this, key: 'current', old, value: was }
          : undefined!,
      )
    }
  }
}

/** `was`: the object behind `initial`. `out`: what a store hands out for it. Both are found when not given. */
export function createItemObservable<T>(initial: T, was: unknown = rawValue(initial), out?: T): ItemObservable<T> {
  return new ItemObs(initial, was, out)
}

/** `fn` runs when the row comes to show another item. */
export function observeItem<T>(obs: ItemObservable<T>, fn: () => void): () => void {
  const sub = { run: fn }
  const k = obs as unknown as Kept
  listen(k, ALL, sub)
  return () => unlisten(k, ALL, sub)
}

/**
 * The item the row shows, as a store hands it out. The reader follows which
 * item that is. What is handed out for an object stays the same while the
 * object takes new keys, so it is found once and kept: a row is read by each
 * of its bindings.
 */
export function readItem<T>(obs: ItemObservable<T>): T {
  track(obs as unknown as Kept, ALL)
  const row = obs as ItemObs<T>
  const out = row._out
  return out && extensible(row._was as object) ? out : (row._out = handOut(row.current))
}

/**
 * A live-reading proxy standing in for `obs.current` — property reads
 * forward to whatever the CURRENT item is (not the item at proxy-creation
 * time), so it's typed as `T` itself: everywhere it's used, it's meant to
 * read exactly like the item it wraps.
 */
export function createItemProxy<T>(obs: ItemObservable<T>): T {
  const item = () => readItem(obs) as Record<PropertyKey, unknown> | null | undefined
  return new Proxy(
    {},
    {
      get(_t, prop) {
        if (prop === GEA_PROXY_RAW) return rawValue(obs.current)
        return item()?.[prop]
      },
      set(_t, prop, value) {
        const cur = item()
        if (cur == null) return false
        cur[prop] = value
        return true
      },
      deleteProperty(_t, prop) {
        const cur = item()
        return cur == null || delete cur[prop]
      },
      has(_t, prop) {
        const cur = item()
        return cur != null && prop in Object(cur)
      },
      ownKeys() {
        const cur = item()
        return cur != null ? Reflect.ownKeys(Object(cur)) : []
      },
      getOwnPropertyDescriptor(_t, prop) {
        const cur = item()
        if (cur == null) return undefined
        return (
          Object.getOwnPropertyDescriptor(Object(cur), prop) ?? {
            enumerable: true,
            configurable: true,
            value: cur[prop],
          }
        )
      },
    },
  ) as T
}
