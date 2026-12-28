import { GEA_SAME_KEY } from '../keyed-list-symbols'
import { GEA_PROXY_RAW } from '../symbols'

// How the rows of a list are brought to show an array.
//
// A list keeps a row for each object of the array it shows: the element, the
// object, and the key the row was made for. When the array has other objects
// or another order, the rows are compared with it. Nothing but the array is
// gone by: what was written to it, and how often, makes no difference.
//
// The rows at the start and at the end that still show what stands there
// are left as they are, which is every row but the ones a change is about.
// In between, a row goes on showing its object wherever that stands now. A
// row whose object went takes another object of its key, the first that is
// left. What is left of the rows goes, and every object that has no row
// gets one.
//
// The rows are told apart by their key. Two rows can have one key all the
// same: an object stands in the array twice, or two objects carry one id.
// What tells them apart then is the object each shows and the order they
// stand in. `byKey` has one row under each key, the last of them, and that
// row names the one before it that has its key (`GEA_SAME_KEY`).

export interface Row {
  key: unknown
  /** The object the row shows, itself. */
  item: unknown
  /** What the array has for it: the object, or the value a store hands out for it. */
  held: unknown
  element: Element
  /** Above zero: the row can be taken by an object. Below zero: the row is new. */
  _i: number
  [GEA_SAME_KEY]?: Row
}

/** Puts the rows `next[j]` to `next[i]`, which come next to each other, into `container` before `ref`. */
export type Place = (container: Node, ref: Node | null, next: Row[], j: number, i: number) => void

/**
 * Puts rows that come next to each other in at once: an element of one of
 * them that looks at the rows around it as it is connected, as a custom
 * element can, finds them all there. The compiler passes it for rows that
 * are not made of native elements alone.
 */
export const together: Place = (container, ref, next, j, i) => {
  const run = document.createDocumentFragment()
  for (; j <= i; j++) run.appendChild(next[j].element)
  container.insertBefore(run, ref)
}

/**
 * The rows of a list in `container`, before `anchor` or at its end. Returns
 * the function that brings them to show an array, and returns them as they
 * stand then. `byKey` is kept: the row under each key. `key` gives the key of
 * an object. `make` makes a row for what the array holds, with `_i` below
 * zero. `show` has a row show another object: the row still names the one it
 * showed. `drop` is called for a row that goes. `place` puts the rows that
 * come in, where each of them going in by itself will not do.
 */
export function rowsBy<R extends Row>(
  container: Node,
  anchor: Node | null,
  byKey: Map<unknown, R>,
  key: (item: any, index: number) => unknown,
  make: (held: any, item: any, index: number, key: unknown) => R,
  show: (row: R, held: any, item: any) => void,
  drop?: (row: R) => void,
  place?: Place | 0,
): (arr: readonly any[]) => R[] {
  let was: R[] = []
  // Two rows have one key.
  let shared = false
  return (arr) => {
    const oldLen = was.length
    const newLen = arr.length
    // `from`: the first place that is not as it was. `oldTo` and `to`: where
    // the rows that are as they were begin again, in the rows and in the array.
    let from = 0
    let oldTo = oldLen
    let to = newLen
    while (from < oldTo && from < to && was[from].held === arr[from]) from++
    while (oldTo > from && to > from && was[oldTo - 1].held === arr[to - 1]) (oldTo--, to--)
    if (from === oldTo && from === to) return was
    // An array as long as it was: only the places that differ are gone
    // through, however far apart they are. Two rows that changed places are
    // two such places, and so is every row whose object was put anew.
    let diff: number[] | undefined
    if (oldTo === to) {
      diff = []
      for (let i = from; i < to; i++) if (was[i].held !== arr[i]) diff.push(i)
    }
    // How many rows, and how many places of the array, are gone through.
    const news = diff ? diff.length : to - from
    const olds = diff ? news : oldTo - from
    let next = was.slice(0, diff ? oldLen : from)
    let kept = 0
    for (let n = 0; n < olds; n++) was[diff ? diff[n] : from + n]._i = 1
    if (olds)
      for (let n = 0; n < news; n++) {
        const i = diff ? diff[n] : from + n
        const held = arr[i]
        const item = held?.[GEA_PROXY_RAW] || held
        // An object takes the row that shows it, or else a row of its key that is left.
        let found: R | undefined
        for (let row = byKey.get(key(item, i)); row; row = row[GEA_SAME_KEY] as R | undefined)
          if (row._i > 0 && (!found || row.item === item)) found = row
        if (found) {
          found._i = 0
          found.held = held
          kept++
          if (found.item !== item) {
            show(found, held, item)
            found.item = item
          }
        }
        next[i] = found as R
      }
    // The rows no object took go. Where the container has nothing but rows,
    // and none of them stays, they go in one step.
    const bulk = !kept && !anchor && olds === oldLen && !container.childNodes[oldLen]
    if (bulk) {
      byKey.clear()
      container.textContent = ''
    }
    if (drop || !bulk)
      for (let n = 0; n < olds; n++) {
        const row = was[diff ? diff[n] : from + n]
        if (row._i > 0) {
          if (drop) drop(row)
          if (!bulk) {
            if (byKey.get(row.key) === row) byKey.delete(row.key)
            row.element.remove()
          }
        }
      }
    for (let n = 0; n < news; n++) {
      const i = diff ? diff[n] : from + n
      if (!next[i]) {
        const held = arr[i]
        const item = held?.[GEA_PROXY_RAW] || held
        const k = key(item, i)
        byKey.set(k, (next[i] = make(held, item, i, k)))
      }
    }
    if (!diff) next = next.concat(was.slice(oldTo))
    // Each row gone through is put before the one after it, from the last.
    // The rows that come next to each other go in from the first of them,
    // as they stand: a `<select>` picks among its options in that order.
    for (let n = news; n--; ) {
      const i = diff ? diff[n] : from + n
      const el = next[i].element
      const ref = next[i + 1]?.element || anchor
      if (next[i]._i < 0) {
        let j = i
        while ((next[j - 1]?._i as number) < 0) j--
        n -= i - j
        if (place) place(container, ref, next, j, i)
        for (; j <= i; j++) {
          if (!place) container.insertBefore(next[j].element, ref)
          next[j]._i = 0
        }
      } else if (el.nextSibling !== ref) container.insertBefore(el, ref)
    }
    was = next
    // A key that names two rows names the last of them, which names the one before it.
    if (shared || byKey.size !== newLen) {
      byKey.clear()
      for (const row of was) {
        row[GEA_SAME_KEY] = byKey.get(row.key)
        byKey.set(row.key, row)
      }
      shared = byKey.size !== newLen
    }
    return was
  }
}
