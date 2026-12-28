import { GEA_PROXY_RAW } from './symbols'
import type { Change } from '../store'
import { GEA_DIRTY_PROPS, prepareDirtyFields, rowChanged, rowShown } from './dirty-symbols'
import type { Disposer } from './disposer'
import { lis } from './keyed-list/lis'
import { entriesOfOneKey, keysRepeat, type Linked } from './keyed-list/one-key'
import { GEA_SAME_KEY } from './keyed-list-symbols'
import type { ItemObservable } from './keyed-list/types'
import type { WrapListUpdate } from './keyed-list/with-list-sync'
import { followRows, listRows } from './list-rows'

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

/** `T` is the item type, knowable at each call site — mirrors `Entry<T>` in `./keyed-list/types`. */
export interface SimpleEntry<T> {
  key: any
  item: T
  element: Element
  disposer?: Disposer
  obs?: ItemObservable<T> | null
  /** The row's index, for a row that shows it. */
  position?: ItemObservable<number>
}

export interface SimpleKeyedListConfig<T, E extends SimpleEntry<T> = SimpleEntry<T>> {
  container: Element
  anchor: Comment
  disposer: Disposer
  root: any
  /** Either a static path on `root` (`['items']`) OR a getter returning the array. */
  path: readonly string[] | (() => T[])
  key: (item: T, idx: number) => any
  createEntry: (item: T, idx: number) => E
  patchEntry: (entry: E, item: T, idx: number) => void
  onItemRemove?: (entry: E) => void
  onByKeyCreated?: (byKey: Map<any, E>) => void
}

/**
 * What a list does with its rows when they can go on in another list: see
 * `keyed-list`. A list without it disposes of a row as it takes it out.
 */
export interface RowExchange<T, E> {
  /** The list lets go of `entry`. True when another list took it: its node stays where that list put it. */
  out(entry: E): boolean
  /** The list lets go of every one of `entries` at once. */
  outAll(entries: E[]): void
  /**
   * Follows the array in place of the list, and gives what stops that, or
   * nothing when the list is to follow it. `rows` gives the rows as they stand.
   */
  follow(update: (arr: T[], changes?: Change[]) => void, rows: () => E[]): (() => void) | undefined
}

// An array a getter works out, as a filtered one, is shown after the lists
// that read the written array itself: `listRows` runs such a list once every
// other list told at the same time has had its turn.
const later = (): void => {}

export function keyedListSimple<T, E extends SimpleEntry<T> = SimpleEntry<T>>(
  cfg: SimpleKeyedListConfig<T, E>,
  wrap?: WrapListUpdate<T>,
  x?: RowExchange<T, E>,
): void {
  const container = cfg.container
  const anchor = cfg.anchor
  const disposer = cfg.disposer
  const root = cfg.root
  const path = cfg.path
  const keyFn = cfg.key
  const createEntry = cfg.createEntry
  const patchEntry = cfg.patchEntry
  const onItemRemove = cfg.onItemRemove
  let entries: E[] = []
  const byKey = new Map<any, E>()
  if (cfg.onByKeyCreated) cfg.onByKeyCreated(byKey)

  const resolveArr = (): T[] => {
    let v = root
    if (typeof path === 'function') v = path()
    else
      for (let i = 0; i < path.length; i++) {
        if (v == null) return []
        v = v[path[i]]
      }
    return Array.isArray(v) ? v : []
  }

  const removeEntry = (entry: E): void => {
    if (onItemRemove) onItemRemove(entry)
    byKey.delete(entry.key)
    if (x) {
      if (x.out(entry)) return
    } else entry.disposer?.dispose()
    if (entry.element.parentNode) entry.element.parentNode.removeChild(entry.element)
  }

  // Two rows have one key: see `keyed-list/one-key`.
  let shared = false
  // A row that was not shown before, for `item`.
  const make = (item: T, idx: number): E => {
    const entry = createEntry(item, idx)
    const before = byKey.get(entry.key)
    if (before) {
      shared = true
      ;(entry as Linked)[GEA_SAME_KEY] = before
    }
    byKey.set(entry.key, entry)
    const raw = unwrap(item) as any
    if (raw && typeof raw === 'object') rowShown(raw, true)
    return entry
  }

  // A row is out of date when another object took its place, or when it was
  // written to since it was last shown.
  const stale = (e: E, item: T): boolean => {
    const raw = unwrap(item) as any
    return e.item !== raw || !!(raw && typeof raw === 'object' && rowChanged(raw))
  }

  // `all`: the row is shown as its object stands, whatever was noted of it.
  const refresh = (e: E, item: T, idx: number, all?: boolean): void => {
    const raw = unwrap(item) as any
    const marked = raw && typeof raw === 'object'
    // A replaced row can differ in any field, not only in those written since.
    if (marked && (all || e.item !== raw)) raw[GEA_DIRTY_PROPS]?.clear()
    patchEntry(e, item, idx)
    if (marked) rowShown(raw)
  }

  const whole = (e: E, item: T, idx: number): void => refresh(e, item, idx, true)

  const bySharedKeys = (arr: T[]): void => {
    entries = entriesOfOneKey(entries, arr, keyFn, createEntry, whole, removeEntry, container, anchor)
    shared = keysRepeat(byKey as Map<unknown, E>, entries)
  }

  // The list goes by the keys: it compares the array with the rows it shows.
  // What it is told with only names the rows that were written to.
  const reconcile = (arr: T[], changes?: Change[]): void => {
    prepareDirtyFields(changes)
    if (shared) return bySharedKeys(arr)
    const newLen = arr.length
    const oldLen = entries.length

    // The rows at the start and at the end that stay: the object that stood
    // there, not written to since, or another one with the key of the row.
    // Only the rows between them are looked up by their keys. `moved`: the
    // row stands at another index than it did, and a key can name the index.
    const rows = unwrap(arr) as T[]
    const stays = (e: E, i: number, moved?: boolean): boolean => {
      const old = stale(e, rows[i])
      if (old || moved) {
        if (keyFn(arr[i], i) !== e.key) return false
        if (old) refresh(e, arr[i], i)
      }
      return true
    }
    let start = 0
    let oldEnd = oldLen
    let newEnd = newLen
    const moved = newLen !== oldLen
    while (start < oldEnd && start < newEnd && stays(entries[start], start)) start++
    while (oldEnd > start && newEnd > start && stays(entries[oldEnd - 1], newEnd - 1, moved)) {
      oldEnd--
      newEnd--
    }
    const count = newEnd - start
    const gone = oldEnd - start
    if (!count && !gone) return

    const between = new Array<E>(count)
    const done = (): void => {
      entries = entries.slice(0, start).concat(between, entries.slice(oldEnd))
    }
    const newKeys = new Array<any>(count)
    // None of the rows between is shown: each is made, and each that was between is taken out.
    let fresh = true
    for (let i = 0; i < count; i++) {
      if (byKey.has((newKeys[i] = keyFn(arr[start + i], start + i)))) fresh = false
    }

    if (fresh) {
      // Every row goes, and the container has the rows and the anchor only:
      // they are taken out at once.
      const all = gone === oldLen && container.childNodes.length === oldLen + 1
      if (all) {
        for (let i = 0; i < oldLen; i++) {
          if (onItemRemove) onItemRemove(entries[i])
          if (!x) entries[i].disposer?.dispose()
        }
        if (x) x.outAll(entries)
        byKey.clear()
      } else {
        for (let i = oldEnd - 1; i >= start; i--) removeEntry(entries[i])
      }
      const frag = container.ownerDocument!.createDocumentFragment()
      for (let i = 0; i < count; i++) frag.appendChild((between[i] = make(arr[start + i], start + i)).element)
      if (all) (container as any).replaceChildren(frag, anchor)
      else container.insertBefore(frag, oldEnd < oldLen ? entries[oldEnd].element : anchor)
      return done()
    }

    for (let i = 0; i < oldLen; i++) (entries[i] as any)._i = i
    // Where each row between was shown, counted from `start`: -1 for a new one.
    const newToOld = new Array<number>(count)
    // A 0/1 number vector, not `boolean[]`. geatsc settles an element carrier
    // for this vector that disagrees with the exact primitive-Boolean fact it
    // derives for `!seenOld[i]`, and aborts the whole compile. Numbers carry
    // the same one-bit state with a representation it can settle.
    const seenOld: number[] = []
    for (let i = 0; i < gone; i++) seenOld.push(0)
    for (let i = 0; i < count; i++) {
      const existing = byKey.get(newKeys[i])
      let oldIdx = -1
      if (existing) {
        oldIdx = ((existing as any)._i as number) - start
        // The array has the key twice: a row that stays has it, or one found
        // before. Nothing was moved yet.
        if (oldIdx < 0 || oldIdx >= gone || seenOld[oldIdx]) return bySharedKeys(arr)
        seenOld[oldIdx] = 1
      }
      newToOld[i] = oldIdx
    }

    for (let i = gone - 1; i >= 0; i--) {
      if (seenOld[i] === 0) removeEntry(entries[start + i])
    }

    const stable = new Set(lis(newToOld))
    let nextRef: Node = oldEnd < oldLen ? entries[oldEnd].element : anchor
    for (let i = count - 1; i >= 0; i--) {
      const oldIdx = newToOld[i]
      const at = start + i
      let entry: E
      if (oldIdx < 0) {
        entry = make(arr[at], at)
        container.insertBefore(entry.element, nextRef)
      } else {
        entry = entries[start + oldIdx]
        if (stale(entry, rows[at])) refresh(entry, arr[at], at)
        if (entry.element.parentNode !== container || !stable.has(i)) container.insertBefore(entry.element, nextRef)
      }
      between[i] = entry
      nextRef = entry.element
    }
    done()
  }

  const firstArr = resolveArr()
  if (firstArr.length) reconcile(firstArr)

  // A row that shows its index reads it from `position`. Rows of one list
  // all have it or none does.
  const place = (arr: T[], changes?: Change[]): void => {
    reconcile(arr, changes)
    for (let i = 0; i < entries.length; i++) {
      const position = entries[i].position
      if (!position) return
      if (position.current !== i) {
        position.current = i
        position._fire()
      }
    }
  }

  const update = wrap ? wrap(place, container, disposer) : place
  disposer.add(
    (x && x.follow(update, () => entries)) ||
      (typeof path === 'function'
        ? listRows<T>(path, update, '', later).stop
        : followRows(root, path, (arr: T[], changes?: Change[]) => update(Array.isArray(arr) ? arr : [], changes))),
  )
}
