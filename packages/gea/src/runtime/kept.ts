import { links } from './links'
import { PAGE } from './page'
import { isArray, rawValue } from './store-helpers'
import type { Sub } from './slots'
import type { Watching } from './watch'

// See `page`: the compiler puts the answer in place of the name.
declare const __GEA_FIELD_ROWS__: unknown

// What the runtime keeps for an object that is read and written through it:
// the one value handed out for it, and who reads each of its slots.
//
// An object is a set of slots: a key, an index, the length of an array, what
// a Map keeps. A value never changes, only a slot does, and the object does
// not know who refers to it. So what is kept is kept with the object itself:
// `store.items[1]`, `store.picked` and a field of another store can be the
// same object, every one of them hands out the same value for it, and a
// write to one of its slots tells whoever read that slot, wherever they
// reached the object from.
//
// A store, a component, the props of a component and a list row are kept in
// the same way: their fields are slots too.
//
// The record is kept by the object, and goes when the object goes. Nothing
// that looks at an object from outside finds it: not `Object.keys`, not
// `Reflect.ownKeys`, not a spread, not a library that copies every own key
// of what it is given. Such a copy has no record of its own, and no way into
// the one of the object it was made from.

/** The slot that is the object as a whole: see `slots`. */
export const ALL: unique symbol = Symbol()
/** The slot that is which keys an object has. */
export const KEYS: unique symbol = Symbol()

/** A write to a slot. */
export interface Write {
  /** The object written to. */
  obj: object
  /** The key or the index written. None when a method of an array ran, or a Map, Set or Date changed in place. */
  key?: PropertyKey
  old?: unknown
  value?: unknown
  /** 1: the key was deleted. 2: a Map, Set or Date changed in place. */
  how?: number
  /** The key was not there before. */
  add?: boolean
  /** The key was written with `Object.defineProperty`. */
  defined?: boolean
  /** The method of an array that ran (`push`, `pop`, `shift`, `unshift`, `splice`, `sort`, `reverse`), its length before and after, its arguments and what it returned. */
  method?: string
  before?: number
  after?: number
  args?: unknown[]
  result?: unknown
}

/** Who reads a slot: one reader, or the set of them. Most slots have one. */
export type Subs = Sub | Set<Sub>

/**
 * What is kept for one object. It is also the traps of the value handed
 * out for the object, so that value needs nothing else: see `values`.
 */
// eslint-disable-next-line @typescript-eslint/no-unsafe-declaration-merging
export class Kept {
  obj: object
  /** The object is an array: every read of it is a read of the whole. */
  arr: boolean
  /** A store or a component: its own fields are what is written. Which kind: see `rootOf` in `values`. */
  root?: number
  /** The one value handed out for the object. Made when it is first handed out. */
  declare proxy?: object
  /** What that value is made over, where it is not made over the object itself: see `values`. */
  declare copy?: object
  /** The object was closed through its value: frozen, sealed, or made to take no new key. */
  declare shut?: boolean
  /** Who reads each key, and `KEYS` for which keys there are. See `slots`. */
  declare by?: Map<PropertyKey, Subs | undefined>
  /**
   * Who reads the object as a whole (`ALL`): what an array holds, what a
   * Map, Set or Date keeps, and every key of a list row.
   */
  declare all?: Subs
  /** What listens to a store through `observe`: see `watch`. */
  declare watch?: Watching
  constructor(obj: object, root?: number) {
    this.obj = obj
    this.arr = isArray(obj)
    this.root = root
  }
}

// The traps are put on the class by `values` and by the parts of the runtime
// that a build carries only where a page needs them.
// eslint-disable-next-line @typescript-eslint/no-unsafe-declaration-merging
export interface Kept extends ProxyHandler<object> {}

const records = new WeakMap<object, Kept>()

/** The record of `obj`, which can be the value handed out for it. */
export function keptOf(obj: object): Kept | undefined {
  return records.get(obj) ?? records.get(rawValue(obj) as object)
}

/** A record for the object `obj` itself, kept with it. */
export function carry(obj: object, root?: number): Kept {
  const k = new Kept(obj, root)
  records.set(obj, k)
  // A list that shows the object waited for this: see `field-rows`.
  if (!PAGE && (typeof __GEA_FIELD_ROWS__ === 'undefined' || !!__GEA_FIELD_ROWS__) && links.born) links.born(k)
  return k
}

/** The record of `obj`, made when it has none. `obj` is the object itself, and no value handed out for one. */
export function recordFor(obj: object): Kept {
  return records.get(obj) ?? carry(obj)
}
