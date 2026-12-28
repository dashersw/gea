import type { Disposer } from '../disposer'
import { GEA_DOM_ITEM } from '../keyed-list-symbols'
import { isArray, rawValue as raw } from '../store-helpers'
import { subscribe } from '../subscribe'
import { handOut } from '../values'
import { createItemObservable } from './item-obs'
import { rowsBy, type Place, type Row } from './rows'
import type { ItemObservable } from './types'

// A list whose rows each follow the object they show and what they read of
// it: rows that are components, and rows no one function can show again.
// The list is told when the array has other rows or another order, and of
// nothing that is written to a row.
//
// Every such list of a page is shown by this one function. What a list has
// of its own is what the compiler hands it: the key of a row, and how a row
// is made.
//
// How the rows are brought to show the array: see `rows`.

export interface ItemRow extends Row {
  element: Element & { [GEA_DOM_ITEM]?: unknown }
  disposer: Disposer
  obs: ItemObservable<unknown>
}

/**
 * Show the array at `prop` of `root` in `container`, before `anchor` or at
 * its end. `create` makes the element of a row from what the row shows, its
 * index and the row's own disposer. `carry`: the element of a row carries
 * the object it shows, for the handlers the rows share. `after` is called
 * with the rows when the list has shown a change it was told of.
 */
export function itemRows(
  container: Node,
  anchor: Node | null,
  root: object | null | undefined,
  prop: string,
  key: (item: any, index: number) => unknown,
  create: (item: ItemObservable<any>, index: number, disposer: Disposer) => Element,
  disposer: Disposer,
  carry?: boolean | 0,
  after?: ((rows: readonly ItemRow[]) => void) | 0,
  place?: Place,
): void {
  const sync = rowsBy<ItemRow>(
    container,
    anchor,
    new Map(),
    key,
    // `held` is what the array holds. A store hands out its own value for it,
    // which is what the row shows: found here once, for every binding of the row.
    (held, item, idx, key) => {
      const d = disposer.child()
      const out = handOut(held)
      const obs = createItemObservable(out, item, out)
      return { key, item, held, element: create(obs, idx, d), _i: -1, disposer: d, obs }
    },
    (row, held, item) => {
      const out = handOut(held)
      if (carry) row.element[GEA_DOM_ITEM] = out
      row.obs.current = out
      row.obs._fire(item)
    },
    (row) => row.disposer.dispose(),
    place,
  )
  const show = (list: unknown): ItemRow[] => sync(isArray(list) ? raw(list) : [])
  show((root as Record<string, unknown> | null | undefined)?.[prop])
  disposer.add(subscribe(root, [prop], after ? (list: unknown) => after(show(list)) : show))
}
