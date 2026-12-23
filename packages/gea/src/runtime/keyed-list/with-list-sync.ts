import type { Change } from '../../store'
import type { Disposer } from '../disposer'

type Reconcile<T> = (items: T[], changes?: Change[]) => void
export type WrapListUpdate<T> = (reconcile: Reconcile<T>, container: Element) => Reconcile<T>

interface ListOwner {
  onItemSync(listId: string, index: number): void
  registerListState?(listId: string, state: { container: Element }): void
  unregisterListState?(listId: string): void
}

/** Only imported for owners with an onItemSync hook. Getter lists enqueue
 * their first tracking pass on mount and may still have work queued at teardown. */
export function withListSync<T>(owner: ListOwner, index: number, getterDisposer?: Disposer): WrapListUpdate<T> {
  const listId = 'L' + index
  return (reconcile, container) => {
    let initial = !!getterDisposer
    let disposed = false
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
      if (initial) initial = false
      else owner.onItemSync(listId, index)
    }
  }
}
