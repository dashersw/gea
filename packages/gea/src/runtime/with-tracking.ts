/**
 * withTracking(disposer, root, fn) — a binding that follows what it reads.
 *
 * While `fn` runs, every read made through a store, a component, the props
 * of a component, a list row or a value a store hands out subscribes the
 * binding to the slot that was read: the object and the key. It runs again
 * when one of them is written: see `slots`.
 *
 * Nothing else decides what a binding depends on. Not where the object sits,
 * not which store it was reached from, not what a getter returned: only what
 * was read while the binding ran.
 *
 * Outside a binding nothing is noted and a read costs nothing extra.
 *
 * A binding lets go of every slot when it runs again, and follows what that
 * run reads. A slot is followed from the read on: what is written to it
 * later in the same run, by the binding itself or by code it called, tells
 * the binding, and it runs again.
 *
 * A binding is one object: the reader that the slots keep, the slots it
 * read, and what it runs. A disposer is given the binding itself.
 */

import type { Disposer } from './disposer'
import type { Kept } from './kept'
import { reportError } from './report-error'
import { links } from './links'
import { PAGE } from './page'
import { enqueue, flushing, holdError, keep, listen, storeRecord, unlisten, type Sub } from './slots'

// See `page`: the compiler puts the answer in place of the name, so it is named where it is asked.
declare const __GEA_LIST_STORES__: unknown
declare const __GEA_CLOSED__: unknown

/** The reader that runs. None when none runs. */
let active: Tracker | null = null

/** The running binding read the slot `key` of the object of `k`. */
export function track(k: Kept, key: PropertyKey): void {
  if (active && listen(k, key, active)) active.slots.push(k, key)
}

/** The running binding read the slot `key` of `obj`. */
export function trackRead(obj: object, key: string | symbol): void {
  if (active) track(keep(obj), key)
}

/**
 * The binding that runs was given something of `obj` that a new read would
 * not give again. It runs again when its run is over: see `ranAgain`. Only
 * the part of the runtime for closed objects asks for it, and names
 * `ranAgain` in `links` when it is there.
 */
export function readAgain(obj: object): void {
  if (active) active.again = obj
}

/** The run of `tracker` is over, and something asked for another. */
export function ranAgain(tracker: Tracker): void {
  const obj = tracker.again!
  tracker.again = undefined
  if (tracker.now) tracker.now({ obj })
  else enqueue(tracker)
}

// A list store that keeps its fields itself says so when one is read: see `links`.
if (!PAGE && (typeof __GEA_LIST_STORES__ === 'undefined' || !!__GEA_LIST_STORES__)) {
  links.read = (store, key) => {
    if (active) track(storeRecord(store), key)
  }
}

/** True while a binding runs. */
export function isTracking(): boolean {
  return !!active
}

/** Test helper — no-op; real reads are noted through the proxies. */
export function trackPath(_path: readonly string[]): void {
  /* no-op */
}

export function untrack<T>(fn: () => T): T {
  const outer = active
  active = null
  try {
    return fn()
  } finally {
    active = outer
  }
}

/**
 * A reader that follows what a function reads: `read` runs the function and
 * subscribes the reader to the slots it reads. Read again, and it follows
 * what that run reads.
 *
 * A binding is such a reader made with `fn`: it runs `fn` with itself, and
 * again when a slot that run read is written. `root`, `get` and `apply` are
 * for a binding of one value: see `bind`. Any other reader is made with
 * nothing, and is given the `run` or the `now` that says what it does when
 * it is told: see `Sub`.
 */
// eslint-disable-next-line @typescript-eslint/no-unsafe-declaration-merging
export class Tracker {
  /** The slots followed: the record of an object, then the key, for each. */
  slots: (Kept | PropertyKey)[] = []
  /** See `readAgain`. */
  declare again?: object
  fn?: (binding: Tracker) => void
  root?: object
  get?: readonly string[] | (() => unknown)
  apply?: (value: unknown) => void

  constructor(
    fn?: (binding: Tracker) => void,
    root?: object,
    get?: readonly string[] | (() => unknown),
    apply?: (value: unknown) => void,
  ) {
    this.fn = fn
    this.root = root
    this.get = get
    this.apply = apply
  }

  /**
   * The binding runs. `first`: it is built with the page, and what it throws
   * goes to whoever builds the page.
   */
  run(first?: boolean): void {
    try {
      this.read(this.fn!, this)
    } catch (error) {
      // While the page is being updated, a binding that throws must not stop
      // the update: it stays as it was, the error is reported when the
      // update is over unless the binding is gone by then, and it runs
      // again when what it read changes.
      if (flushing) holdError(error, this)
      else if (first) {
        this.dispose()
        throw error
      } else reportError(error)
    }
  }

  /** `fn` is called with `arg`: a caller needs no function of its own for each reader. */
  read<T, A>(fn: (arg: A) => T, arg?: A): T {
    this.stop()
    const outer = active
    // eslint-disable-next-line @typescript-eslint/no-this-alias
    active = this
    try {
      return fn(arg as A)
    } finally {
      active = outer
      if ((typeof __GEA_CLOSED__ === 'undefined' || !!__GEA_CLOSED__) && this.again) links.again!(this)
    }
  }

  /** Lets go of every slot. */
  stop(): void {
    const slots = this.slots
    for (let i = 0; i < slots.length; i += 2) unlisten(slots[i] as Kept, slots[i + 1] as PropertyKey, this)
    slots.length = 0
  }

  /** The reader is gone: a disposer calls this. */
  dispose(): void {
    this.dead = true
    this.stop()
  }
}
// eslint-disable-next-line @typescript-eslint/no-unsafe-declaration-merging
export interface Tracker extends Omit<Sub, 'run'> {}

/** Runs `binding` for the first time and hands it to `disposer`. */
export function begin(disposer: Disposer, binding: Tracker): void {
  const disposed = disposer.n
  binding.run(true)
  // The run itself took away what the binding belongs to.
  if (disposer.n !== disposed) binding.dispose()
  else disposer.add(binding)
}

/**
 * `root`, `_staticDeps` and `_list` are accepted for callers that still pass
 * them. Every run follows what it reads.
 */
export function withTracking(
  disposer: Disposer,
  _root: object,
  fn: () => void,
  _staticDeps?: boolean,
  _list?: boolean,
): void {
  begin(disposer, new Tracker(fn))
}
