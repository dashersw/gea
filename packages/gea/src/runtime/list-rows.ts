import type { Change } from '../store'
import { markRow, prepareDirtyFields } from './dirty-symbols'
import { keptOf, type Write } from './kept'
import { ALL, enqueue, keep, listen, unlisten, type Sub } from './slots'
import { plain, rawValue } from './store-helpers'
import { foreign, readPath } from './subscribe'
import { links } from './links'
import { Tracker } from './with-tracking'

// How a list follows the array it shows.
//
// A list reads three things, and subscribes to each as any reader does:
//
//   - where the array is: the slots on the way to it, or whatever a getter
//     read to make it. A write there means the array is read again.
//   - the array: what it holds. A write there comes with what happened to
//     it, as far as a list can use that: rows went in at the end, rows went
//     out, two rows changed places.
//   - each row it shows: every key of the row. A write there names the row
//     and the key, and marks the row for the list.
//
// What it noted is handed to the list once, when the code that wrote is
// done. The notes are a hint for speed: a list that gets none compares the
// array with the rows it shows.
//
// A list has a quick way for each kind of change: rows written to, rows
// added at the end, rows taken out, places written to. Notes of one kind
// are handed over as they are. Any mix of them is handed over as an order
// that changed, and the list compares.
//
// The list keeps no table of the rows it follows. It hears of every write
// to the array, a silent one included, and so of every row that comes in
// and of every row that goes out. A row that left is followed until the
// list is next told, and let go of then: one that is written to and put
// back before that is noted as any row is. Where a write does not say
// which rows left, the rows the array has now are followed anew.
//
// What a row is given to be followed is one object for all the rows of an
// array. When the list comes to follow another array it lets go of every
// row it followed in one step: that object is told no more, and the rows
// of the new array are given a new one.

/**
 * The object a list follows for `item`: a plain object or an array, or
 * anything the runtime already keeps a record for, such as a store.
 */
function rowOf(item: unknown): object | undefined {
  if (!item || typeof item !== 'object') return
  const row = rawValue(item)
  if (plain(row) || keptOf(row)) return row
}

// A silent write to a row leaves the list as it is.
function still(): void {}

// Every row that was given `sub` is let go, in one step. What it called is
// taken from it: the rows go on holding `sub`, and must not hold the list.
function letGo(sub: Sub): void {
  sub.dead = true
  sub.now = undefined
}

export interface Rows<T> {
  /** The array as it stands when the list begins to follow it. */
  first: T[]
  stop(): void
}

/**
 * Follow the array that `resolve` reads through the stores, and call `update`
 * with it, and with what was noted, whenever it or a row in it changed.
 *
 * `prop` is the name the notes carry. With `leaving`, that is called first
 * with the array, and `update` once every other list told at the same time
 * had its own called: a row can then move from one list to another.
 */
export function listRows<T>(
  resolve: () => unknown,
  update: (arr: T[], changes?: Change[]) => void,
  prop = '',
  leaving?: (arr: T[]) => void,
): Rows<T> {
  // The array followed, itself, and as it was read.
  let raw: unknown[] | undefined
  let arr: T[] = []
  // Where the array is was written: it is read again.
  let again = false
  // The array, or where it is, was written silently: the list shows
  // something else than the array has, and no note says what.
  let lost = false
  // What every note names as its path.
  const parts = [prop]
  // What was noted since the list was last told.
  let changes: Change[] | undefined

  const note = (change: Partial<Change>): void => {
    ;(changes ??= []).push(change as Change)
    enqueue(sub)
  }

  // A write to a row is noted for the list, and the list is run.
  const wrote = (row: object, field: PropertyKey, previousValue?: unknown, newValue?: unknown): void =>
    note({ type: 'update', row, field, previousValue, newValue, prop, pathParts: parts })
  const rowNow = (w: Write): void => {
    const row = w.obj
    if (w.method) {
      // A row that is an array, changed by one of its methods: every place
      // in it can show something else.
      const n = Math.max(w.before!, w.after!)
      for (let i = 0; i < n; i++) wrote(row, String(i))
      wrote(row, 'length')
    } else if (w.how === 2) wrote(row, 'size')
    else wrote(row, w.key!, w.old, w.value)
  }
  // What the rows followed now were given. None of the readers here that
  // have a `now` has a `run`: it is not used for them.
  const rowSub = (): Sub => ({ now: rowNow, behind: still }) as unknown as Sub
  let rows = rowSub()

  // `item` came into the array.
  const follow = (item: unknown): object | undefined => {
    const row = rowOf(item)
    if (row) listen(keep(row), ALL, rows)
    return row
  }

  // What left the array since the list was last told, and what the rows
  // of an array that was cut were given then.
  let left: unknown[] | undefined
  let former: Sub[] | undefined

  // Rows left the array and the write does not name each: those it has now
  // are followed anew. `late`: the array is the same one, and the rows that
  // left it are let go of when the list is told.
  const followAll = (late?: boolean): void => {
    if (late) (former ??= []).push(rows)
    else letGo(rows)
    rows = rowSub()
    for (let i = 0; i < raw!.length; i++) follow(raw![i])
  }

  // The list is told, or follows again after silent writes: what left the
  // array and is not back in it is let go of.
  const release = (): void => {
    const gone = left
    former?.forEach(letGo)
    former = left = undefined
    gone?.forEach((item) => {
      const row = rowOf(item)
      if (row && !raw!.includes(item)) unlisten(keep(row), ALL, rows)
    })
  }

  const arrSub = {
    // A silent write changes which rows the array has as any other does.
    direct: true,
    behind: resync,
    now(w: Write, silent?: number) {
      const args = w.args
      // What left the array, where that is one row.
      let out = w.old
      if (args) {
        const cut = w.method === 'splice'
        // What a method put in: a splice after its first two arguments.
        for (let i = cut ? 2 : 0; i < args.length; i++) follow(args[i])
        // And what it took out.
        out = cut ? (w.result as unknown[])[0] : w.result
      } else {
        // The row that came in is shown as it stands.
        const row = follow(w.value)
        if (row) markRow(row)
      }
      if (
        w.method === 'splice'
          ? (w.result as unknown[]).length > 1
          : w.key === 'length' && (w.value as number) < (w.old as number)
      ) {
        followAll(true)
      } else if (out !== raw && rowOf(out)) (left ??= []).push(out)
      if (!silent) {
        // What happened to the array, where the page has a list that goes by
        // that: see `list-notes`. Any other list compares.
        const change: Partial<Change> = links.change ? links.change(w) : {}
        change.prop = prop
        change.pathParts = parts
        change.type ??= links.change ? 'update' : 'reorder'
        note(change)
      }
    },
  } as unknown as Sub

  const tracker = new Tracker()
  tracker.behind = resync
  tracker.now = () => {
    again = true
    enqueue(sub)
  }

  // The list is told. What it gets describes one array, changed in place:
  // for another array the notes only say which rows were written to.
  let hints: Change[] | undefined
  // The array is another one than the list last showed.
  let fresh = false

  // Read the array again. Where it is another array than before, its rows are followed then.
  const read = (): void => {
    again = false
    const value = tracker.read(resolve)
    arr = (Array.isArray(value) ? value : []) as T[]
    const next = rawValue(arr) as unknown[]
    if (next === raw) return
    if (raw) unlisten(keep(raw), ALL, arrSub)
    raw = next
    listen(keep(next), ALL, arrSub)
    followAll()
    fresh = true
  }

  const apply: Sub = {
    run() {
      release()
      const noted = hints
      const mixed = lost
      hints = undefined
      lost = false
      if (fresh) {
        fresh = false
        // Another list over the same rows can have shown them since, and
        // cleared their marks. The notes still name every row written to.
        prepareDirtyFields(noted)
        return update(arr)
      }
      // A list that goes by the notes gets them sorted out: see `list-notes`.
      // Any other one only takes the rows they name.
      update(arr, links.sorted ? links.sorted(noted, mixed, prop, parts) : noted)
    },
  }

  // The array, or where it is, was written silently. The list follows the
  // array and the rows that are there now, and is shown nothing: the next
  // change it is told of, it compares the array with the rows it shows.
  function resync(): void {
    read()
    release()
    lost = true
  }

  const sub: Sub = {
    run() {
      if (again) read()
      const noted = changes
      changes = undefined
      if (noted) hints = hints ? hints.concat(noted) : noted
      if (leaving) {
        leaving(arr)
        // Every list told with this one has said which rows leave it.
        enqueue(apply)
      } else apply.run()
    },
  }

  read()
  fresh = false

  return {
    first: arr,
    stop() {
      sub.dead = apply.dead = arrSub.dead = true
      tracker.dispose()
      if (raw) unlisten(keep(raw), ALL, arrSub)
      former?.forEach(letGo)
      letGo(rows)
    },
  }
}

/**
 * `fn` is a list over the array at `path` of `root`: it is called with the
 * array, and with what happened to it and to its rows. `read`: how the array
 * is read, for a list that needs no value of the store for it.
 */
export function listenList(
  root: object,
  path: string | readonly string[],
  fn: (value: unknown, changes?: Change[]) => void,
  read?: () => unknown,
): () => void {
  const parts = typeof path === 'string' ? [path] : path
  return listRows(read ?? (() => readPath(root, parts)), fn, parts[parts.length - 1]).stop
}

/**
 * `fn` follows the array at `path` of `root`, a store or a component, and
 * the rows in it: it is called with the array and with what happened to it.
 */
export function followRows<V>(
  root: object | null | undefined,
  path: readonly string[],
  fn: (v: V, changes?: Change[]) => void,
): () => void {
  if (!root) return () => {}
  const handler = fn as (value: unknown, changes?: Change[]) => void
  if (foreign(root)) return root.observe(path.length > 1 ? path : (path[0] ?? ''), handler)
  return listenList(root, path, handler)
}

// A store whose `observe` is asked for a list answers here: see `links`.
links.rows = listenList
