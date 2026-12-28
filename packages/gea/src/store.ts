/**
 * Reactive store — a proxy over the instance. Its fields are slots like the
 * keys of any object: a read notes the slot for the binding that runs, a
 * write tells whoever read it. See `runtime/slots`.
 *
 * Public API:
 *   class MyStore extends Store { count = 0; inc() { this.count++ } }
 *   const s = new MyStore()
 *   s.observe('count', (val) => console.log(val))
 *   s.count++   // logs: 1
 */

export { GEA_DIRTY, GEA_DIRTY_PROPS } from './runtime/dirty-symbols'
import { StoreBase } from './runtime/store-base'
import { linkAll } from './runtime/watch-link'

// A store that the compiler did not write out can hold anything and be
// observed: it has every part of the runtime. See `runtime/links`.
linkAll()

export type StoreObserver = (value: any, changes: Change[]) => void

export interface Change {
  prop: string
  previousValue?: any
  /** Populated for runtime consumers — equals [prop, ...innerPath]. */
  pathParts?: string[]
  /** 'update' by default; 'append' when a push/etc. extended the array tail;
   * 'reorder' for reverse/sort/unshift and splice that changed order without
   * net +/- (keyed-list treats it as structural to force general reconcile). */
  type?: 'update' | 'append' | 'remove' | 'add' | 'delete' | 'reorder'
  /** Append meta: start index and count of the newly added tail items. */
  start?: number
  count?: number
  /** In-place array-item property update — arix = item index in the parent array. */
  aipu?: boolean
  /** The item carries dirty-property metadata for the keyed-list fast path. */
  itemDirty?: boolean
  /** Compiled stores preserve the written field for each keyed-list observer. */
  row?: object
  field?: PropertyKey
  /**
   * The row is one above a nested write, changed in the field that leads
   * down to it. Lists read these records. A handler that an application
   * passes to `observe` does not receive them.
   */
  above?: boolean
  arix?: number
  /** Value after change. */
  newValue?: any
  /** Target object that was mutated (proxy or raw). */
  target?: any
}

// Alias retained for broader runtime import shape.
export type StoreChange = Change

export function samePathParts(a?: string[], b?: string[]): boolean {
  if (a === b) return true
  if (!a || !b) return false
  const len = a.length
  if (len !== b.length) return false
  for (let i = 0; i < len; i++) if (a[i] !== b[i]) return false
  return true
}

/**
 * A store: a class whose fields are followed. Whatever reads a field is
 * told when it is written, and `observe` calls a handler after anything in
 * a field changed.
 *
 * The compiler writes a store module out as a store that carries only the
 * parts of the runtime the page needs. This class, used as it is, has them
 * all.
 */
export class Store extends StoreBase {}
