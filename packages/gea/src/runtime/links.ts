import type { Change } from '../store'
import type { Kept, Write } from './kept'
import type { Sub } from './slots'
import type { Tracker } from './with-tracking'

// A list store that the compiler writes out for a store module keeps its
// fields, its lists and the handlers of its one value itself. A page that
// has nothing else to follow carries no other part of the store runtime.
//
// Where a build has more of the runtime, each part names itself here when
// its module is run, and the list store and that part tell each other of
// what they read and write: a binding that reads a row through the value
// the stores hand out for it is told when a method of the list store writes
// to the row, and a list of that store is told when the row is written to
// through that value.

type Handler = (value: unknown, changes?: Change[]) => void

export interface Links {
  /** `with-tracking`: the binding that runs read the slot `key` of `obj`. */
  read?: (obj: object, key: string) => void
  /** A binding asked to run again when its run is over: see `readAgain` in `with-tracking`. */
  again?: (tracker: Tracker) => void
  /** `slots`: the write `w` was made. Whoever read the slot is told. */
  wrote?: (w: Write) => void
  /** `silent`: run `fn`. What it writes to `store`, and to any object, tells no reader. */
  silent?: (store: object | null | undefined, fn: () => void) => void
  /** `silent`: how the write `w` to the slot `key` is told. 0: as any write is. */
  hush?: (k: Kept | undefined, key: PropertyKey, w: Write, keys?: boolean) => number
  /** `silent`: `sub` reads a slot that was written silently. */
  hushed?: (sub: Sub, w: Write, silent: number) => void
  /** `watch`: called when a flush begins. The handlers an application passed to `observe` are called there. */
  first?: () => void
  /** `slots`: call the handlers of `store` and run every binding that was told, now. */
  flush?: (store: object) => void
  /** `slots`: a browser event was dispatched. Run what was told, unless a handler of the application waits. */
  eventEnd?: () => void
  /** `watch`: true when a handler that the application passed to `observe` waits to be called. */
  waits?: () => boolean
  /** `ssr`: the traps of a store or a component, where a server renders pages. */
  rootTraps?: () => ProxyHandler<object>
  /** `values`: the one value the stores hand out for `value`. */
  out?: <V>(value: V) => V
  /** `taken` of `values` and `tell` of `slots`, for a part of the runtime that is carried without them. */
  taken?: <V>(value: V) => V
  tell?: (k: Kept | undefined, key: PropertyKey, w: Write, keys?: boolean) => void
  /** `held-objects`: what a read that found the Map, Set or Date `value` hands out. */
  held?: <V extends object>(value: V) => V
  /** `held-objects`: the Map, Set or Date `value` tells of its changes from now on. */
  reports?: (value: object) => boolean
  /** `closed`: a copy of `obj` that the value of an object that is closed is made over. */
  copy?: <T extends object>(obj: T) => T
  /** `closed`: true when one of the keys of `obj` cannot be written or reconfigured and holds an object. */
  fixed?: (obj: object) => boolean
  /** `closed`: what a read of `prop` gives through the value of `k`, where a read would hand out `out`. */
  given?: (k: Kept, t: object, prop: string, out: unknown) => unknown
  /** The method `val` that was read under `prop` of the array of `k`, as its value gives it: see `array-methods`. */
  method?: (k: Kept, prop: string, val: (this: unknown, ...args: unknown[]) => unknown) => unknown
  /** `list-notes`: what the write `w` did to an array, as far as a list can use it. Without it, a list compares. */
  change?: (w: Write) => Partial<Change>
  /**
   * `list-notes`: the notes a list is told with, as a list that goes by them
   * takes them. `mixed`: the list lost track of what was written.
   */
  sorted?: (noted: Change[] | undefined, mixed: boolean, prop: string, pathParts: string[]) => Change[] | undefined
  /** `list-rows`: `fn` is a list over the array at `path` of `root`. */
  rows?: (root: object, path: string | readonly string[], fn: Handler, read?: () => unknown) => () => void
  /** `field-rows`: the record `k` was made. A list that shows its object and waited for the record follows it. */
  born?: (k: Kept) => void
  /**
   * `field-rows`: the record of `obj`, made now, where a list that shows the
   * object waits for one. What is written to the object without a value of a
   * store, by a list store or by a store the compiler wrote out, is told to it.
   */
  waited?: (obj: object) => Kept | undefined
  /** `compiled-lean-store`: a handler of the application, or a binding, follows `path` of `store`. */
  observe?: (store: object, path: string | readonly string[], handler: Handler, internal?: symbol) => () => void
}

export const links: Links = {}

/**
 * The list stores of the page. Each is called with a write made to an
 * object by another of them, or through the value the stores hand out for
 * it: a list of the store that shows the object is told. `silent`: the
 * write was made silently, and is shown with the next one that is not.
 */
export const listStores: ((w: Write, silent?: number) => void)[] = []

/**
 * `what` was called for, and the build left the part of the runtime for it
 * out. A build carries a part where a module of it names what the part is
 * for, the application's own or one of a dependency that is bundled with
 * it. So no code of the build comes here: only what is done to a store from
 * outside of it.
 */
export function missing(what: string): never {
  throw new Error(`[gea] ${what} is not in this build`)
}

/**
 * `store.observe(path, handler)` of a list store, for what is no list of
 * its own: a handler of the application, or a binding of the runtime.
 */
export function listStoreObserve(
  store: object,
  path: string | readonly string[],
  handler: Handler,
  internal?: symbol,
): () => void {
  return (links.observe ?? missing('observe'))(store, path, handler, internal)
}
