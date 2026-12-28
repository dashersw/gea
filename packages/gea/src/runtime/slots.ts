import { GEA_LOOSE } from './internal-symbols'
import { ALL, KEYS, carry, keptOf, type Kept, type Subs, type Write } from './kept'
import { links, listStores } from './links'
import { mounts } from './mounts'
import { PAGE } from './page'
import { reportError } from './report-error'
import { isArray, rawValue } from './store-helpers'

// See `page`: the compiler puts the answer in place of the name, so it is named where it is asked.
declare const __GEA_LIST_STORES__: unknown
declare const __GEA_SILENT__: unknown
declare const __GEA_OBSERVE__: unknown
declare const __GEA_METHODS__: unknown
declare const __GEA_AFTER_RENDER__: unknown
declare const __GEA_FIELD_ROWS__: unknown
declare const __GEA_WRITES__: unknown
declare const __GEA_LATE__: unknown

// The one way anything in the runtime follows a change: a reader subscribes
// to a slot of an object, and a write to that slot tells it.
//
// A slot is the object and a key. A binding subscribes to the slots it reads
// while it runs: see `with-tracking`. A write tells the readers of the slot
// written and nothing else: no object is asked who holds it, and nothing is
// told because of where the object sits.
//
// An array is one slot: every index, its length and its methods read the
// same thing, what the array holds. So is what a Map, a Set or a Date keeps.
//
// A reader that is told is run once, with every other reader told since,
// when the code that wrote is done: in a microtask, or when `flush` is
// called. A reader with `now` is called at the write itself instead, with
// the write: a list and `observe` use it to note what happened.
//
// Only such a reader looks at what the write was. A build that has none,
// and nothing else that asks (a store that writes silently, a list store),
// does not put the write together where a field, an array or a row is
// written: see `__GEA_WRITES__` in `page`. The compiler finds such a
// reader by how it is written, so each one is given its hook as a method,
// a key or an assignment of that name, written out. No comment spells one.
//
// A store can write silently, so that no reader runs: see `silent`. That is
// a part of the runtime a build carries only where something asks for it.

// `ALL` subscribes to what the object holds as a whole: see above. `KEYS`
// subscribes to which keys an object has.
export { ALL, KEYS }

export interface Sub {
  /** Called once after the writes that told it. Not used for a reader with `now`. */
  run(): void
  /**
   * Called at each write instead, before anything else runs. It notes the
   * write, and queues with `enqueue` whatever is to run afterwards.
   */
  now?(w: Write, silent?: number): void
  /** `now` is called also while a store writes silently, with `silent` set. */
  direct?: boolean
  /**
   * Called when silent writes are over that changed what the reader
   * follows: it follows what is there now, and shows nothing.
   */
  behind?(): void
  /** Waiting to be run. */
  queued?: boolean
  /** Not to be run any more. It is left out of a slot the next time the slot is written. */
  dead?: boolean
  /** Running. */
  busy?: boolean
  /** The flush it last ran in, and how often it ran in it. */
  turn?: number
  spins?: number
}

// The readers of a slot: none, the one there is, or a set of them. Most
// slots have one reader, and a row has the list that shows it.
function readers(k: Kept, key: PropertyKey): Subs | undefined {
  return key === ALL ? k.all : k.by?.get(key)
}

function keepReaders(k: Kept, key: PropertyKey, subs: Subs | undefined): void {
  if (key === ALL) k.all = subs
  else (k.by ??= new Map()).set(key, subs)
}

/** `sub` is told of every write to the slot `key` of the object of `k`. True when it was not told of them before. */
export function listen(k: Kept, key: PropertyKey, sub: Sub): boolean {
  const had = readers(k, key)
  if (had === sub) return false
  if (had instanceof Set) return had.size !== had.add(sub).size
  // A reader that is gone is not kept for the one that comes.
  keepReaders(k, key, had && !had.dead ? new Set<Sub>().add(had).add(sub) : sub)
  return true
}

export function unlisten(k: Kept, key: PropertyKey, sub: Sub): void {
  const had = readers(k, key)
  if (had === sub || (had instanceof Set && had.delete(sub) && !had.size)) keepReaders(k, key, undefined)
}

/** The record of `obj`, made when it has none. */
export function keep(obj: object, root?: number): Kept {
  // The record is kept with the object, not with the value handed out for it.
  return keptOf(obj) ?? carry(rawValue(obj), root)
}

// ── Telling ─────────────────────────────────────────────────────────────

let queue: Sub[] = []
// What runs once the readers that were told have all run: see `enqueue`.
// Only the hook of a list asks for it (`listSync`), and a build without one
// has the one queue: see `__GEA_LATE__` in `page`.
let last: Sub[] = []
let scheduled = false

function one(sub: Sub, w: Write, silent: number): void {
  if ((typeof __GEA_SILENT__ === 'undefined' || !!__GEA_SILENT__) && silent) links.hushed!(sub, w, silent)
  else if ((typeof __GEA_WRITES__ === 'undefined' || !!__GEA_WRITES__) && sub.now) sub.now(w)
  else enqueue(sub)
}

function each(subs: Subs | undefined, w: Write, silent: number): void {
  if (subs instanceof Set) {
    for (const sub of subs) {
      if (sub.dead) subs.delete(sub)
      else one(sub, w, silent)
    }
  } else if (subs && !subs.dead) one(subs, w, silent)
}

function told(k: Kept, key: PropertyKey, w: Write, keys: boolean | undefined, silent: number): void {
  if (key !== ALL) each(readers(k, key), w, silent)
  if (keys) each(readers(k, KEYS), w, silent)
  each(k.all, w, silent)
}

/**
 * The write `w` was made to the slot `key` of the object of `k`. `keys`: a
 * key came to be or went, so whoever read which keys there are is told too.
 * An object that nothing read through a store has no record: only a list
 * store that shows it is told. See `links`.
 */
export function tell(k: Kept | undefined, key: PropertyKey, w: Write, keys?: boolean): void {
  // How the write is told while a store writes silently: see `silent`.
  const silent =
    (typeof __GEA_SILENT__ === 'undefined' || !!__GEA_SILENT__) && (PAGE || links.hush)
      ? links.hush!(k, key, w, keys)
      : 0
  if (!PAGE && (typeof __GEA_LIST_STORES__ === 'undefined' || !!__GEA_LIST_STORES__)) {
    for (let i = 0; i < listStores.length; i++) listStores[i](w, silent)
  }
  if (k) told(k, key, w, keys, silent)
}

/**
 * The record of `obj` for a write made to it directly: the one it has, or
 * the one a list that shows the object waits for. See `field-rows`.
 */
function shown(obj: object): Kept | undefined {
  return (
    keptOf(obj) ??
    (!PAGE && (typeof __GEA_FIELD_ROWS__ === 'undefined' || !!__GEA_FIELD_ROWS__) && links.waited
      ? links.waited(obj)
      : undefined)
  )
}

/**
 * `obj` was written to directly, under `key`. Whoever reads that slot is
 * told. An object that nothing has read through a store, and that no list
 * shows, has no reader.
 */
export function rowWritten(obj: object, key: PropertyKey, old: unknown, value: unknown): void {
  const k = shown(obj)
  if (k) tell(k, isArray(obj) ? ALL : key, { obj, key, old, value })
}

/**
 * The rows of `batch` were written to directly, each under the same key:
 * the key, then for every row the row, what it had and what it has.
 */
export function rowsWritten(batch: unknown[]): void {
  for (let i = 1; i + 2 < batch.length; i += 3) {
    rowWritten(batch[i] as object, batch[0] as PropertyKey, batch[i + 1], batch[i + 2])
  }
}

/**
 * `sub` is run with the readers told since the last flush. `late`: when
 * every reader told in that flush has run, and every reader they told in
 * turn, so that it sees the page as they left it. The hook of a list that
 * tells its owner the rows are in place is run so.
 */
export function enqueue(sub: Sub, late?: boolean): void {
  if (sub.queued || sub.dead) return
  sub.queued = true
  ;((typeof __GEA_LATE__ === 'undefined' || !!__GEA_LATE__) && late ? last : queue).push(sub)
  if (!scheduled) {
    scheduled = true
    queueMicrotask(flush)
  }
}

/** True when something waits to be run. */
export function pending(): boolean {
  return typeof __GEA_LATE__ === 'undefined' || !!__GEA_LATE__ ? queue.length + last.length > 0 : queue.length > 0
}

// How often one reader runs in a flush before it is taken to be told
// without end, by what it writes itself or by what the readers it tells
// write.
const SPINS = 100
/**
 * How many flushes are under way, one inside the other. Above zero an error
 * in one binding must not stop the rest: see `with-tracking`.
 */
export let flushing = 0
// Which the outermost of them is.
let turn = 0

// A binding inside a branch or a row hears of a change before the condition
// that takes the branch away: in `{user && <p>{user.name}</p>}` the text
// reads `user.name` once more when `user` becomes null, and only then is
// the paragraph removed. What such a binding could not read is no error of
// the page that results. So an error of a binding is kept until the update
// is over, and reported then unless the binding is gone.
//
// It is over when what was queued while the page was updated has run, and
// no other update began since: a list takes its rows away in a microtask of
// its own.

/** `error` was thrown by the binding `sub` while the page was being updated. */
export function holdError(error: unknown, sub: Sub, seen?: number): void {
  queueMicrotask(() => {
    if (turn !== seen) holdError(error, sub, turn)
    else if (!sub.dead) reportError(error)
  })
}

/**
 * Run every reader that was told. One that is told while they run, by what
 * another one wrote, runs after them, until nothing is told any more.
 * `readersOnly`: the handlers that an application passed to `observe`,
 * which are called first, are left out. See `watch`.
 *
 * A reader that keeps being told is run `SPINS` times, then left as it
 * stands until the next write tells it, and an error is reported.
 */
export function flush(readersOnly?: boolean): void {
  scheduled = false
  if ((typeof __GEA_OBSERVE__ === 'undefined' || !!__GEA_OBSERVE__) && !readersOnly && (PAGE || links.first))
    links.first!()
  if (!flushing++) turn++
  // The readers that are running further out: they run when that run is over.
  const outer: Sub[] = []
  try {
    while (pending()) {
      let told = queue
      if (!(typeof __GEA_LATE__ === 'undefined' || !!__GEA_LATE__) || told.length) queue = []
      else {
        told = last
        last = []
      }
      // A component that renders meanwhile, in a branch or a row that comes
      // to be shown, runs its `onAfterRender` when these have run: see `after-render`.
      if (typeof __GEA_AFTER_RENDER__ === 'undefined' || !!__GEA_AFTER_RENDER__) mounts.n++
      for (const sub of told) {
        sub.queued = false
        if (sub.dead) continue
        if (sub.busy) {
          outer.push(sub)
          continue
        }
        if (sub.turn !== turn) {
          sub.turn = turn
          sub.spins = 0
        }
        if (sub.spins!++ >= SPINS) {
          if (sub.spins === SPINS + 1) {
            reportError(new Error(`[gea] A binding ran ${SPINS} times in one update: it writes what it reads.`))
          }
          continue
        }
        sub.busy = true
        try {
          sub.run()
        } catch (error) {
          reportError(error)
        }
        sub.busy = false
      }
      if ((typeof __GEA_AFTER_RENDER__ === 'undefined' || !!__GEA_AFTER_RENDER__) && !--mounts.n) mounts.run?.(true)
    }
  } finally {
    flushing--
    outer.forEach((sub) => enqueue(sub))
  }
}

// ── A list store that keeps its fields itself ───────────────────────────
// See `links`. Such a store writes to its array, to its rows and to its
// fields itself, and says so here: whoever read the slot is told.

if (!PAGE && (typeof __GEA_LIST_STORES__ === 'undefined' || !!__GEA_LIST_STORES__)) {
  links.wrote = (w) => {
    const obj = w.obj
    const k = shown(obj)
    if (k) {
      const key = w.method || isArray(obj) ? ALL : w.key!
      told(
        k,
        key,
        w,
        w.add,
        (typeof __GEA_SILENT__ === 'undefined' || !!__GEA_SILENT__) && links.hush ? links.hush(k, key, w, w.add) : 0,
      )
    }
  }
  // What the rest of the runtime was told while a browser event is
  // dispatched is run at the end of that event, and not in a microtask
  // after it, on a page that has a list store: the lists of such a store
  // are brought up to date there, and the page is whole when the event is
  // over.
  //
  // Where a handler that the application passed to `observe` waits to be
  // called, the microtask stands: the handlers are called first, as in
  // every flush, and they stay asynchronous.
  links.eventEnd = () => {
    if (
      listStores.length &&
      pending() &&
      !((typeof __GEA_OBSERVE__ === 'undefined' || !!__GEA_OBSERVE__) && links.waits?.())
    )
      flush(true)
  }
  links.flush = flushStore
}

/** The record of such a store. It is itself the value handed out for it. */
export function storeRecord(store: object): Kept {
  const k = keep(store, 1)
  k.proxy ??= store
  return k
}

/**
 * The record of the store `store`, which can be reached through an object
 * that passes reads on to it. A list store that keeps its fields itself has
 * a record from now on: see `links`. None for what is no store.
 */
export function recordOf(store: object | null | undefined): Kept | undefined {
  const raw = store && rawValue(store)
  return raw
    ? (keptOf(raw) ?? (!PAGE && (raw as { [GEA_LOOSE]?: boolean })[GEA_LOOSE] ? storeRecord(raw) : undefined))
    : undefined
}

/**
 * Call the observers of the store `store`, and run every binding that was
 * told of a change, now. The store can be reached through an object that
 * passes reads on to it.
 */
export function flushStore(store: object | null | undefined): void {
  if (typeof __GEA_OBSERVE__ === 'undefined' || !!__GEA_OBSERVE__) keptOf(store as object)?.watch?.deliver()
  if (pending()) flush(true)
}

// The part for the methods of an array is carried without this module: see `links`.
if (typeof __GEA_METHODS__ === 'undefined' || !!__GEA_METHODS__) links.tell = tell
