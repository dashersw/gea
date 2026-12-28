import type { Change } from '../../store'
import type { Disposer } from '../disposer'
import { GEA_DOM_ITEM } from '../keyed-list-symbols'
import { rawValue as raw } from '../store-helpers'
import { GEA_PROXY_RAW } from '../symbols'
import { nodesByKey, nodesOfOneKey, rowsIn } from './one-key'

// The list of a list store: a store module the compiler wrote out so that it
// keeps its one array itself. The store keeps the rows as they are, names
// each row that was written to and the field, and has the array, so this
// list needs no marks on the rows.
//
// Every such list of a page is shown by this one function. What a list has
// of its own is what the compiler hands it: how a row is made, how a row is
// shown again, and the field that is its key.

export type RowNode = Element & { [GEA_DOM_ITEM]?: any }

/**
 * What a list and the store it shows have for each other. The store gives
 * `r`, which reads the array, and `i`, which finds a row in it. The list
 * gives `p`, which shows what a method of the store did, and `h`, which
 * tells whether the list shows the object a write was made to.
 */
export interface ListView {
  r?: () => any[]
  i?: (row: any) => number
  p?: (arr: any[], edits: any[]) => void
  h?: (w: { obj: any; key: PropertyKey; old?: unknown }) => unknown
}

interface ListStore {
  observe(
    prop: string,
    handler: (value: unknown, changes?: Change[]) => void,
    internal: symbol,
    view: ListView,
  ): () => void
}

/**
 * Show the array at `prop` of the list store `root` as the children of
 * `container`. `key` is the field of a row that is its key. `patch` shows a
 * row again: every field of it, or the one that is named. `own` is called
 * with the index of the rows, each under its key, whenever the list takes a
 * new one. `direct`: rows go into the container one by one. `after` is
 * called with what the list was told, when it has shown it.
 */
export function storeRows(
  container: Element,
  root: ListStore,
  prop: string,
  key: string,
  create: (item: any, index: number) => RowNode,
  patch: (node: RowNode, item: any, field?: PropertyKey) => void,
  view: ListView,
  disposer: Disposer,
  own: (byKey: Map<unknown, RowNode>) => void,
  direct?: boolean,
  after?: (changes?: Change[]) => void,
): void {
  let byKey!: Map<unknown, RowNode>
  const fresh = (): void => own((byKey = new Map()))
  fresh()
  let prev: unknown
  // Two rows have one key: the index cannot be gone by, and the rows are
  // told apart by the object each shows and the order they stand in.
  let shared: boolean | undefined
  const keyOf = (item: any): unknown => item[key]
  // The new object can have more differences than one field: all are shown.
  const show = (node: RowNode, item: any): void => {
    node[GEA_DOM_ITEM] = item
    patch(node, item)
  }
  // `was`: the index the rows on the page are in, where that is no longer the one of the list.
  const several = (arr: any[], was?: Map<unknown, RowNode>): void => {
    prev = arr
    shared = nodesOfOneKey(container, arr, keyOf, create, show, byKey, was)
  }
  const remove = (k: unknown): void => {
    const node = byKey.get(k)!
    byKey.delete(k)
    node.remove()
  }
  const make = (arr: any[]): void => {
    const to: Node = direct ? container : document.createDocumentFragment()
    for (let i = byKey.size; i < arr.length; i++) {
      const item = arr[i]
      const node = create(item, i)
      byKey.set(item[key], node)
      to.appendChild(node)
    }
    if (!direct) container.appendChild(to)
    if (byKey.size !== arr.length) shared = nodesByKey(container, keyOf, byKey)
  }
  const replaceAll = (arr: any[]): void => {
    const newLen = arr.length
    const retained = byKey
    fresh()
    const nodes = new Array<RowNode>(newLen)
    for (let i = 0; i < newLen; i++) {
      const item = arr[i]
      const k = item[key]
      let node = retained.get(k)
      if (node) show(node, item)
      else node = create(item, i)
      nodes[i] = node
      byKey.set(k, node)
    }
    // The array has a key twice: the rows on the page are still the ones to start from.
    if (byKey.size !== newLen) several(arr, retained)
    else container.replaceChildren(...nodes)
  }
  const reconcile = (value: unknown, changes?: Change[]): void => {
    const arr: any[] = Array.isArray(value) ? value : []
    if (shared) return several(arr)
    const same = arr === prev
    const grown = arr.length - byKey.size
    if (same && changes!.length === 1 && changes![0].type === 'remove' && grown === -1) {
      // The note names the row that went out.
      const gone = raw(changes![0].previousValue)
      if (gone && raw(byKey.get(gone[key])?.[GEA_DOM_ITEM]) === gone) return remove(gone[key])
      const idx = changes![0].start!
      if (idx >= 0 && idx < byKey.size) {
        // The container can have children that are no rows of the list.
        const children: ArrayLike<RowNode> = container.children
        return remove((children.length === byKey.size ? children : rowsIn(container))[idx][GEA_DOM_ITEM][key])
      }
    }
    prev = arr
    if (same && !grown) {
      // Rows were written to, and none got another key.
      if (!changes!.some((change) => change.aipu || change.type || change.field === key)) {
        for (const { row, field } of changes!) {
          const node = row && byKey.get((row as any)[key])
          if (node && raw(node[GEA_DOM_ITEM]) === row) patch(node, row, field)
        }
        return
      }
      // Places were written to.
      if (changes!.every((change) => change.arix! >= 0 && change.arix! < arr.length)) {
        if (changes!.length === 2) {
          const a = changes![0].arix!
          const b = changes![1].arix!
          // A view subscribed after the writes already has the new order.
          // Compare against this view's nodes before exchanging them.
          const children = container.children as ArrayLike<RowNode | undefined>
          const nodeA = children[a]
          const nodeB = children[b]
          if (a < b && nodeA?.[GEA_DOM_ITEM] === arr[b] && nodeB?.[GEA_DOM_ITEM] === arr[a]) {
            const ref = nodeB!.nextSibling
            container.insertBefore(nodeB!, nodeA!)
            container.insertBefore(nodeA!, ref)
            return
          }
        }
        for (const change of changes!) {
          const item = arr[change.arix!]
          if (change.previousValue?.[key] !== item[key]) return replaceAll(arr)
          show(byKey.get(item[key])!, item)
        }
        return
      }
    }
    let appended = 0
    if (
      !byKey.size ||
      (same &&
        changes!.every((change) => ((appended += change.count!), change.type === 'append')) &&
        appended === grown)
    )
      make(arr)
    else if (arr.length) replaceAll(arr)
    else {
      if (container.childNodes.length === byKey.size) container.textContent = ''
      else for (const node of byKey.values()) node.remove()
      byKey.clear()
    }
  }
  // What a method of the store did, as it is: the row that went out, or the
  // rows whose one field was written, with no record made for each.
  view.p = (arr, edits) => {
    if (shared) several(arr)
    else if (edits.length === 2) remove(edits[1][key])
    else if (edits[0] === key) replaceAll(arr)
    else
      for (let i = 1; i < edits.length; i += 3) {
        const row = edits[i]
        patch(byKey.get(row[key])!, row, edits[0])
      }
    if (after) after()
  }
  // A write to the key names the key the row had.
  view.h = (w) => shared || raw(byKey.get(w.key === key ? w.old : w.obj[key])?.[GEA_DOM_ITEM]) === w.obj
  disposer.add(
    root.observe(
      prop,
      after
        ? (value, changes) => {
            reconcile(value, changes)
            after(changes)
          }
        : reconcile,
      GEA_PROXY_RAW,
      view,
    ),
  )
  reconcile(view.r!())
}
