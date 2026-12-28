import type { Kept, Write } from './kept'
import { links } from './links'
import { reportError } from './report-error'
import { ALL, enqueue, recordOf, type Sub } from './slots'
import { isObject } from './store-helpers'

// A store can write silently: `store.silent(fn)`. What `fn` writes runs no
// reader. A reader of a slot that got or lost an object that way no longer
// follows what is there: it is left behind. One that can follow again
// without showing anything does so when the silent writes are over. Any
// other runs with the next write that tells anyone, and shows the page as
// the store has it then.
//
// It is a part of the runtime that a build takes only where a module the
// plugin compiles names `silent`, and the `Store` class brings it itself.

// The stores that write without telling.
let quiet: Kept[] = []
// The readers left behind by the silent writes under way, and those that
// wait for the next write.
let hushed = new Set<Sub>()
const waiting = new Set<Sub>()

// How the write `w` to the slot `key` is told. 0: as any write is. 1:
// silently. 2: silently, and what a reader follows from this slot on can be
// something else now: an object came or went, a key did, or an array or
// what a Map or Set keeps changed. `k`: the record of the object written
// to, when it has one.
function hush(k: Kept | undefined, key: PropertyKey, w: Write, keys?: boolean): number {
  // A store that is silent does not silence another one.
  if (!quiet.length || (k?.root && !quiet.includes(k))) {
    // A write tells its readers: those left behind run with them.
    if (k && waiting.size) {
      waiting.forEach((sub) => enqueue(sub))
      waiting.clear()
    }
    return 0
  }
  // A key that was deleted comes with `keys`, a method that ran with `ALL`.
  return keys || key === ALL || isObject(w.old) || isObject(w.value) ? 2 : 1
}

// `sub` reads a slot that was written silently.
function hushedOne(sub: Sub, w: Write, silent: number): void {
  if (sub.now && sub.direct) {
    sub.now(w, silent)
    // One that can follow again does so as well when the silent writes are over.
    if (!sub.behind) return
  }
  if (silent > 1) hushed.add(sub)
}

/**
 * Run `fn`. What it writes to the fields of the store of `k`, and to any
 * plain object, array, Map, Set or Date, tells no reader.
 */
export function silently(k: Kept, fn: () => void): void {
  const outer = quiet
  quiet = [...outer, k]
  try {
    fn()
  } finally {
    quiet = outer
    const left = hushed
    // The silent writes are over.
    if (!outer.length) {
      hushed = new Set()
      left.forEach((sub) => {
        if (sub.dead) return
        if (sub.behind) {
          try {
            sub.behind()
          } catch (error) {
            reportError(error)
          }
        } else waiting.add(sub)
      })
    }
  }
}

/**
 * Run `fn`: what it writes to `store`, and to any object, tells no reader.
 * What the observers of the store were not told yet, of writes made before,
 * is dropped with it.
 */
function silent(store: object | null | undefined, fn: () => void): void {
  const k = recordOf(store)
  if (!k) return fn()
  silently(k, fn)
  k.watch?.drop()
}

/** A build has this part from now on. */
export function linkSilent(): void {
  links.hush = hush
  links.hushed = hushedOne
  links.silent = silent
}
