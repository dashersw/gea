import type { Change } from '../../store'
import type { Disposer } from '../disposer'
import { enqueue, type Sub } from '../slots'

type Reconcile<T> = (items: T[], changes?: Change[]) => void
export type WrapListUpdate<T> = (reconcile: Reconcile<T>, container: Element, disposer: Disposer) => Reconcile<T>

interface ListOwner {
  onItemSync(listId: string, index: number): void
  registerListState?(listId: string, state: { container: Element }): void
  unregisterListState?(listId: string): void
}

/**
 * `owner.onItemSync` is called after an update of list `index`, once every
 * binding the update told has run: a row that shows its position shows the
 * new one by then. Returns what a list calls when it has updated.
 */
export function listSync(owner: ListOwner, index: number, disposer: Disposer): () => void {
  const listId = 'L' + index
  const sync: Sub = {
    run() {
      owner.onItemSync(listId, index)
    },
  }
  disposer.add(() => {
    sync.dead = true
  })
  return () => enqueue(sync, true)
}

/** Only imported for owners with an onItemSync hook. A getter list may still have work queued at teardown. */
export function withListSync<T>(owner: ListOwner, index: number, getterDisposer?: Disposer): WrapListUpdate<T> {
  const listId = 'L' + index
  return (reconcile, container, disposer) => {
    let disposed = false
    const synced = listSync(owner, index, disposer)
    if (getterDisposer) {
      owner.registerListState?.(listId, { container })
      getterDisposer.add(() => {
        disposed = true
        owner.unregisterListState?.(listId)
      })
    }
    return (items, changes) => {
      if (disposed) return
      reconcile(items, changes)
      synced()
    }
  }
}
