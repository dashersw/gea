import type { Disposer } from '../disposer'
import { keptOf, recordFor, type Write } from '../kept'
import { links } from '../links'
import { GEA_DOM_ITEM, GEA_SAME_KEY } from '../keyed-list-symbols'
import { ALL, enqueue, listen, type Sub } from '../slots'
import { isArray, plain, rawValue as raw } from '../store-helpers'
import { foreign } from '../subscribe'
import { Tracker, track } from '../with-tracking'
import { rowsBy, type Place, type Row } from './rows'
import type { ListView, RowNode } from './store-rows'

// See `page`: the compiler puts the answer in place of the name.
declare const __GEA_SILENT__: unknown

// A list whose rows are elements, each found by one field of the object it
// shows.
//
// Every such list of a page is shown by this one function. What a list has
// of its own is what the compiler hands it: how a row is made, how a row is
// shown again, the field that is its key, and the bit of each field a row
// shows.
//
// The list reads two things, as any reader does. The array: where it is,
// and every place of it. A write there means the rows are compared with the
// array: see `rows`. And each object it shows: a write to one names the
// field, and the row shows that field again.
//
// An object is written to through the value a store hands out for it, and it
// has a record from when it is first handed out: see `kept`. Most rows of a
// list are never handed out. So a list follows the record of an object that
// has one, and waits for the others: `waiting` names who waits for each
// object, once for each row that shows it, and a record that is made takes
// them as its readers. A row that goes waits no more. A record is not let go
// of: what is written to its object then finds no row that shows it.

/** Who waits for the record of each object: one reader, or one for each row that shows the object. */
export const waiting = new Map<object, Sub | Sub[]>()

links.waited = (obj) => (waiting.has(obj) ? recordFor(obj) : undefined)
links.born = (k) => {
  const subs = waiting.get(k.obj)
  if (subs) {
    waiting.delete(k.obj)
    k.all = isArray(subs) ? new Set(subs) : subs
  }
}

interface FieldRow extends Row {
  element: RowNode
}

// A silent write to an object leaves the list as it is.
function still(): void {}

/**
 * Show the array at `prop` of `root` as the children of `container`. `key`
 * is the field of a row that is its key. `patch` shows a row again: the
 * fields of `mask`. `bit` gives the bit of a field in that mask. `own` is
 * called with the index of the rows, each under its key. `after` is called
 * when the list has shown what it was told.
 */
export function fieldRows(
  container: Element,
  root: any,
  prop: string,
  key: string,
  create: (item: any, index: number) => RowNode,
  patch: (node: RowNode, item: any, mask: number) => void,
  view: ListView,
  disposer: Disposer,
  bit: (field: PropertyKey) => number,
  own?: ((byKey: Map<unknown, Row>) => void) | 0,
  after?: (() => void) | 0,
  place?: Place,
): void {
  const byKey = new Map<unknown, FieldRow>()
  let rows: FieldRow[] = []
  // What was written to the objects shown since the list last ran: the fields of each, as bits.
  const noted = new Map<any, number>()
  // 1: the array, or where it is, was written. 2: so was the key of an object.
  let moved = 0
  const tracker = new Tracker()
  // What every object shown is followed by: it is told what is written to any of them.
  const rowSub = {
    now(w: Write) {
      if (w.key === key) moved = 2
      else noted.set(w.obj, noted.get(w.obj)! | (w.key == null ? -1 : bit(w.key)))
      enqueue(tracker)
    },
  } as unknown as Sub
  // When silent writes are over the rows are still the ones shown: see `tracker.behind`.
  if (typeof __GEA_SILENT__ === 'undefined' || !!__GEA_SILENT__) rowSub.behind = still
  // `item` is the object itself, as a row comes to show it.
  const follow = (item: object): void => {
    const k = keptOf(item)
    if (k) listen(k, ALL, rowSub)
    else {
      const subs = waiting.get(item)
      waiting.set(item, subs ? ([] as Sub[]).concat(subs, rowSub) : rowSub)
    }
  }
  // A row that showed `item` shows it no more.
  const letGo = (item: object): void => {
    const subs = waiting.get(item)
    if (isArray(subs)) subs.splice(subs.indexOf(rowSub) >>> 0, 1)
    if (subs === rowSub || (subs && !(subs as Sub[]).length)) waiting.delete(item)
  }
  const sync = rowsBy<FieldRow>(
    container,
    null,
    byKey,
    (item) => item[key],
    (held, item, index, key) => {
      follow(item)
      return { key, item, held, element: create(held, index), _i: -1 }
    },
    (row, held, item) => {
      letGo(row.item as object)
      follow(item)
      patch(row.element, (row.element[GEA_DOM_ITEM] = held), -1)
    },
    (row) => letGo(row.item as object),
    place,
  )
  const read = (): any[] => {
    const value = root[prop]
    if (!isArray(value)) return []
    // What is written to any place of the array is written to what the list shows.
    const k = keptOf(value)
    if (k) track(k, ALL)
    return raw(value)
  }
  const show = (): void => {
    moved = 0
    rows = sync(tracker.read(read))
  }
  tracker.now = () => {
    moved ||= 1
    enqueue(tracker)
  }
  // Silent writes are over: the list follows what is there now, and shows
  // nothing. A write to an object that came silently is one it hears of: the
  // object has no row to wait with, so it is given its record.
  if (typeof __GEA_SILENT__ === 'undefined' || !!__GEA_SILENT__)
    tracker.behind = () => {
      moved ||= 1
      for (const held of tracker.read(read)) {
        const item = raw(held)
        const k = plain(item) ? recordFor(item) : keptOf(item)
        if (k) listen(k, ALL, rowSub)
      }
    }
  tracker.run = () => {
    if (moved) {
      // An object whose key was written gets a new row.
      if (moved > 1) for (const row of rows) if ((row.item as any)[key] !== row.key) row.held = 0
      show()
    }
    noted.forEach((mask, item) => {
      for (let row = byKey.get(item[key]); row; row = row[GEA_SAME_KEY] as FieldRow | undefined)
        if (row.item === item) patch(row.element, item, mask)
    })
    noted.clear()
    if (after) after()
  }
  if (own) own(byKey)
  show()
  disposer.add(() => {
    tracker.dispose()
    rowSub.dead = true
    rowSub.now = undefined
    for (const row of rows) letGo(row.item as object)
  })
  // A store this runtime does not keep tells of a change itself, and not of
  // what changed: every row that stays is shown again.
  if (foreign(root))
    disposer.add(
      root.observe(prop, () => {
        for (const row of rows) noted.set(row.item, -1)
        moved = 1
        tracker.run()
      }),
    )
  // Where the object of a row stands in the array now, by its key: a getter
  // can return other objects each time. Nowhere once it is taken out, also
  // before the list has run again.
  view.i ||= (held) => {
    const value = root[prop]
    return isArray(value) ? raw(value).findIndex((item) => item[key] === held[key]) : -1
  }
}
