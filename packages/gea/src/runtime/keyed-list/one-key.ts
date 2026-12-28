import { GEA_DOM_ITEM, GEA_SAME_KEY } from '../keyed-list-symbols'
import { rawValue as unwrap } from '../store-helpers'

// The rows of a list are told apart by their key. Two rows can have one key
// all the same: an object stands in the array twice, or two objects carry
// one id. The key then names several rows, and what tells them apart is the
// object each shows and the order they stand in.
//
// A list keeps to its quick ways while each key names one row. When a key
// comes to name two, the list hands its rows over to `rowsOfOneKey` at each
// change, until each key names one row again.
//
// The list finds a row by its key in `byKey`, which has one row under each
// key: the last of them. That row names the one before it that has its key
// (`GEA_SAME_KEY`), and that one the one before it. What looks rows up by
// their key, as a class that a field of the store chooses does, reaches
// every row of the key that way: `classOfRows`.

/**
 * Bring the rows a list shows to show `arr`. `shown` has them under the key
 * each was made for, in the order they stand. A row goes on showing the
 * object it shows while that has the key the row was made for: an object
 * whose key was written gets a new row, as it does in a list where each key
 * names one row. A row whose object went takes another of its key, the first
 * that is left. Every row that stays is shown as its object stands: a mark
 * on an object that says it was written to cannot tell two rows of it apart.
 * Returns the rows as they stand now.
 */
export function rowsOfOneKey<R>(
  shown: Map<unknown, R[]>,
  arr: readonly unknown[],
  keyOf: (item: any, index: number) => unknown,
  rowItem: (row: R) => unknown,
  rowNode: (row: R) => Node,
  make: (item: any, index: number) => R,
  patch: (row: R, item: any, index: number) => void,
  remove: (row: R) => void,
  container: Node,
  anchor: Node | null,
): R[] {
  const keys: unknown[] = []
  const next = Array.from(arr, (item, i): R | undefined => {
    const of = shown.get((keys[i] = keyOf(item, i)))
    const obj = unwrap(item)
    const at = of ? of.findIndex((row) => rowItem(row) === obj) : -1
    return at < 0 ? undefined : of!.splice(at, 1)[0]
  })
  for (let i = 0; i < next.length; i++) next[i] ??= shown.get(keys[i])?.shift()
  shown.forEach((of) => of.forEach((row) => remove(row)))
  let ref = anchor
  for (let i = next.length; i--; ) {
    let row = next[i]
    if (row) patch(row, arr[i], i)
    else row = next[i] = make(arr[i], i)
    const node = rowNode(row)
    if (node.parentNode !== container || node.nextSibling !== ref) container.insertBefore(node, ref)
    ref = node
  }
  return next as R[]
}

interface Entry {
  key: unknown
  item: unknown
  element: Node
}

const entryItem = (entry: Entry): unknown => entry.item
const entryNode = (entry: Entry): Node => entry.element

/** `rowsOfOneKey` for rows that are kept as `{ key, item, element }`. */
export function entriesOfOneKey<E extends Entry>(
  entries: readonly E[],
  arr: readonly unknown[],
  keyOf: (item: any, index: number) => unknown,
  make: (item: any, index: number) => E,
  patch: (entry: E, item: any, index: number) => void,
  remove: (entry: E) => void,
  container: Node,
  anchor: Node | null,
): E[] {
  const shown = new Map<unknown, E[]>()
  for (const entry of entries) {
    const of = shown.get(entry.key)
    if (of) of.push(entry)
    else shown.set(entry.key, [entry])
  }
  return rowsOfOneKey<E>(shown, arr, keyOf, entryItem, entryNode, make, patch, remove, container, anchor)
}

/**
 * `byKey` is filled anew from `entries`. Returns true when two of them have
 * one key: `byKey` then has the last of each, and cannot be gone by.
 */
export function keysRepeat<E extends Entry>(byKey: Map<unknown, E>, entries: readonly E[]): boolean {
  byKey.clear()
  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i] as E & Linked
    entry[GEA_SAME_KEY] = byKey.get(entry.key)
    byKey.set(entry.key, entry)
  }
  return byKey.size !== entries.length
}

export type Linked = { [GEA_SAME_KEY]?: unknown; element?: Element }

/**
 * `row` is what a list has under a key: a node, or a row kept as
 * `{ element }`. It and every row before it that has its key get `cls` as
 * their class. With no class they are as they were made: without the
 * attribute.
 */
export function classOfRows(row: unknown, cls: string): void {
  for (let r = row as Linked | undefined; r; r = r[GEA_SAME_KEY] as Linked | undefined) {
    const el = r.element || (r as Element)
    if (cls) el.className = cls
    else el.removeAttribute('class')
  }
}

type RowNode = Element & { [GEA_DOM_ITEM]?: any; [GEA_SAME_KEY]?: Element }

/**
 * `rowsOfOneKey` for a list whose rows are the children of `container`,
 * each carrying its object. `was` has the rows as the list had them last:
 * each under the key it was made for, the last of a key naming the one
 * before it. `byKey` is filled anew from the rows: returns true when two of
 * them have one key.
 */
export function nodesOfOneKey(
  container: Element,
  raw: readonly unknown[],
  keyOf: (item: any) => unknown,
  make: (item: any, index: number) => Element,
  patch: (node: Element, item: any) => void,
  byKey: Map<unknown, Element>,
  was: Map<unknown, Element> = byKey,
): boolean {
  const shown = new Map<unknown, RowNode[]>()
  was.forEach((row: RowNode | undefined, key) => {
    const of: RowNode[] = []
    for (; row; row = row[GEA_SAME_KEY]) of.unshift(row)
    shown.set(key, of)
  })
  const next = rowsOfOneKey<RowNode>(
    shown,
    raw,
    keyOf,
    (node) => unwrap(node[GEA_DOM_ITEM]),
    (node) => node,
    make,
    patch,
    (node) => node.remove(),
    container,
    null,
  )
  return link(next, keyOf, byKey)
}

/** The children of `container` that are rows of its list. */
export function rowsIn(container: Element): RowNode[] {
  return Array.prototype.filter.call(container.children, (node: RowNode) => node[GEA_DOM_ITEM] !== undefined)
}

function link(rows: readonly RowNode[], keyOf: (item: any) => unknown, byKey: Map<unknown, Element>): boolean {
  byKey.clear()
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i]
    const key = keyOf(row[GEA_DOM_ITEM])
    const before = byKey.get(key)
    if (before || row[GEA_SAME_KEY]) row[GEA_SAME_KEY] = before
    byKey.set(key, row)
  }
  return byKey.size !== rows.length
}

/**
 * `byKey` is filled anew from the rows that are the children of
 * `container`. Returns true when two of them have one key.
 */
export function nodesByKey(container: Element, keyOf: (item: any) => unknown, byKey: Map<unknown, Element>): boolean {
  return link(rowsIn(container), keyOf, byKey)
}
