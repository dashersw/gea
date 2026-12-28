import type { Disposer } from '../disposer'
import { createItemObservable } from './item-obs'
import type { ItemRow } from './item-rows'
import type { ItemObservable } from './types'

// A row that shows its index reads it from an observable, which the list
// sets again when the row moves. Only a page that has such a row carries
// this.

const POSITION = Symbol()

type Indexed = Element & { [POSITION]?: ItemObservable<number> }

/** `create` for a row that shows its index: it takes the index as an observable. */
export function rowIndexed<T>(
  create: (item: T, index: ItemObservable<number>, disposer: Disposer) => Element,
): (item: T, index: number, disposer: Disposer) => Element {
  return (item, index, disposer) => {
    const position = createItemObservable(index)
    const el: Indexed = create(item, position, disposer)
    el[POSITION] = position
    return el
  }
}

/**
 * What a list calls with its rows when it has updated: a row that stays may
 * have moved even if its object is the same one, and is told its index.
 * `then` is called after that.
 */
export function rowIndexes(then?: () => void): (rows: readonly ItemRow[]) => void {
  return (rows) => {
    for (let i = 0; i < rows.length; i++) {
      const position = (rows[i].element as Indexed)[POSITION]!
      if (position.current !== i) {
        position.current = i
        position._fire()
      }
    }
    if (then) then()
  }
}
