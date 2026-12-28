import { CompiledLeanStore } from './compiled-lean-store'
import { flush } from './slots'

/**
 * What the `Store` class, the `Component` class and the router are: a store
 * that is not written out by the compiler. Its own function fields are
 * handed out as they are, and a write to a getter of the class that has no
 * setter says nothing.
 *
 * It carries no part of the runtime that a build takes only where the page
 * needs it: see `links`. The `Store` class brings them all.
 */
export class StoreBase extends CompiledLeanStore {
  /** Run every binding and every observer that was told of a change. */
  static flushAll(): void {
    flush()
  }

  constructor(initialData?: Record<string, any>) {
    super(2)
    if (initialData) for (const key in initialData) (this as Record<string, any>)[key] = initialData[key]
  }
}
