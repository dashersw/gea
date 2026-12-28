/**
 * keyedList — a keyed list whose rows can go on in another list.
 *
 * The list itself is `keyedListSimple`: it compares the array with the rows
 * it shows, by their keys. This module adds what a list needs to hand a row
 * over: a row that leaves is kept until the update is over, and a list that
 * comes to show its key in that time takes it, with its nodes, its disposer
 * and its bindings (`keyed-list/rescue`). The compiler calls `keyedList`
 * only at a `.map()` site whose rows read nothing from the component that
 * built them: every other site calls `keyedListSimple`, and carries none of
 * this.
 *
 * The compiler gives each site three closures:
 *
 *   - `createEntry(item, idx) => Entry`: the row for an item. It looks for
 *     one that waits under the key (`_rescue`) before it builds one.
 *   - `patchEntry(e, newItem, newIdx)`: the row shows another object.
 *   - `onItemRemove?(e)`: cleanup when a row is removed.
 */

import type { Disposer } from './disposer'
import { listRows } from './list-rows'
import { rowChanged, rowShown } from './dirty-symbols'
import { GEA_PROXY_RAW } from './symbols'
import type { Entry } from './keyed-list/types'
import type { WrapListUpdate } from './keyed-list/with-list-sync'
import { _consumeClaim, _defer, _deferBulk, _markClaimable, _trackLive } from './keyed-list/rescue'
import { keyedListSimple } from './keyed-list-simple'

/** Unwrap a proxy value to its raw target. */
// A top-level FUNCTION DECLARATION, not a `const` holding an arrow: an
// unannotated module-scope callable const has no sealed binding subject
// under geatsc (`representation-plan coverage gap for
// VariableDeclaration`) because its `any -> any` signature admits no exact
// ABI. A function declaration is its own emitted callable and needs no
// value carrier. Body is unchanged.
function unwrap<V>(v: V): V {
  const rawTarget = v && typeof v === 'object' && (v as Record<symbol, unknown>)[GEA_PROXY_RAW]
  return (rawTarget as V) || v
}

export { GEA_DOM_ITEM, GEA_DOM_KEY } from './keyed-list-symbols'

export type { Entry, ItemObservable } from './keyed-list/types'

/**
 * `T` is the list item's type — knowable at each `.map()` call site (the
 * compiler emits one `keyedList()` invocation per site, closed over the
 * source array's real element type). `root` stays a structural `any`: it's
 * whatever object `path`/getter reads through (a component instance, a
 * nested store, ...), and — unlike the item — resolving it further would
 * need the same path-typed machinery `subscribe()` documents as a genuine
 * dynamic boundary.
 */
export interface KeyedListConfig<T> {
  container: Element
  anchor: Comment
  disposer: Disposer
  root: any
  /**
   * Per-site rescue queue. The compiler emits one `Map<string, Entry<T>>`
   * literal per `.map()` site at module scope and threads it through here so
   * two unrelated sites can't collide. Optional for hand-written callers (a
   * fresh map is allocated when omitted, disabling cross-render rescue but
   * keeping the disposer microtask intact).
   */
  pending?: Map<string, Entry<T>>
  /**
   * Rows of this list can move to another list that shares `pending`. No
   * component owns them: each is created with a disposer of its own, and a
   * list that is torn down lets go of the rows it holds, like rows it removes.
   */
  ownsRows?: boolean
  /** Either a static path on `root` (`['items']`) OR a getter returning the array. */
  path: readonly string[] | (() => T[])
  key: (item: T, idx: number) => string
  /** Compiler-specialized: create a new entry for this item at index `idx`. */
  createEntry: (item: T, idx: number) => Entry<T>
  /** Compiler-specialized: apply a new item identity to an existing entry. */
  patchEntry: (e: Entry<T>, newItem: T, newIdx: number) => void
  /** Optional: user-level cleanup on row removal (relational-class map delete). */
  onItemRemove?: (e: Entry<T>) => void
  /** Optional: gives relational-class setup access to the kernel's byKey Map. */
  onByKeyCreated?: (byKey: Map<string, Entry<T>>) => void
}

/**
 * A list whose rows can go on in another list: `keyedListSimple`, and what
 * `keyed-list/rescue` does with the rows the list lets go of.
 */
export function keyedList<T>(cfg: KeyedListConfig<T>, wrap?: WrapListUpdate<T>): void {
  const path = cfg.path
  const keyFn = cfg.key
  const makeEntry = cfg.createEntry
  const patchEntry = cfg.patchEntry
  const pending: Map<string, Entry<T>> = cfg.pending ?? new Map()

  // True while a row of the list is marked as leaving it.
  let leaving = false

  const markEntriesLeaving = (entries: Entry<T>[], next: T[]): void => {
    if (entries.length === 0) return
    const nextByKey = new Map<string, Set<T>>()
    for (let i = 0; i < next.length; i++) {
      const k = keyFn(next[i], i)
      let bucket = nextByKey.get(k)
      if (!bucket) nextByKey.set(k, (bucket = new Set()))
      bucket.add(unwrap(next[i]))
    }
    for (let i = 0; i < entries.length; i++) {
      const e = entries[i]
      const goes = !nextByKey.get(e.key)?.has(e.item)
      if (goes) leaving = true
      _markClaimable(e, goes)
    }
  }

  // The rows the list still shows did not leave it. One whose object was
  // replaced under its key was marked, and stays here: another list that
  // comes to show the new object makes a row of its own.
  const staying = (entries: Entry<T>[]): void => {
    if (!leaving) return
    leaving = false
    for (let i = 0; i < entries.length; i++) _markClaimable(entries[i], false)
  }

  keyedListSimple<T, Entry<T>>(
    {
      ...cfg,
      // A row that another list showed until now comes with its nodes, as that
      // list last showed it: one written to since is shown as it stands.
      createEntry: (item: T, idx: number): Entry<T> => {
        const e = makeEntry(item, idx)
        const raw = unwrap(item) as any
        if (raw && typeof raw === 'object' && rowChanged(raw)) {
          patchEntry(e, item, idx)
          rowShown(raw)
        }
        _trackLive(pending, e)
        return e
      },
    },
    wrap,
    {
      // The row is disposed of once the update is over, unless a list took it by then.
      out: (e) => {
        if (_consumeClaim(e)) return true
        _defer(pending, e)
        return false
      },
      outAll: (entries) => _deferBulk(pending, entries),
      follow: (update, rows) => {
        // A list that is torn down lets go of its rows, like rows it removes.
        if (cfg.ownsRows) cfg.disposer.add(() => _deferBulk(pending, rows().splice(0)))
        if (typeof path !== 'function') return
        // The rows that leave this list are marked first, and the list is
        // brought up to date once every list told with it has marked its own:
        // a row can then move from one list to another.
        return listRows<T>(
          path,
          (arr, changes) => {
            update(arr, changes)
            staying(rows())
          },
          '',
          (next) => markEntriesLeaving(rows(), next),
        ).stop
      },
    },
  )
}
