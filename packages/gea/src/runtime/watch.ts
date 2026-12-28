import type { Change } from '../store'
import { reportError } from './report-error'
import type { Kept, Write } from './kept'
import { changeOf } from './array-change'
import { links } from './links'
import { PAGE } from './page'
import { ALL, KEYS, keep, listen, unlisten, type Sub } from './slots'
import { behind, describe, isArray, isObject, keysOf, owns, plain, protoOf } from './store-helpers'
import { handOut } from './values'
import { untrack } from './with-tracking'

// `store.observe(path, handler)`: the handler is called after anything in
// the field changed, however deep, with a record of each change.
//
// It is built on the same subscriptions as everything else. A field that is
// observed subscribes to its own slot of the store, and to every object that
// can be reached from what the field has: it goes down from the field, and
// goes on into whatever is written into an object it follows. So only a
// store that is observed pays for it, and only for the fields observed.
//
// An object that was taken out of the field is let go the next time
// something below the field is written, or when the handlers are called.
//
// The handlers of a store are called together, in a microtask after the
// writes and before the bindings that were told run: what a handler writes
// in turn, the page shows with the rest. The handlers hear of what a
// handler wrote in a microtask of its own.
//
// A handler hears of what is written after it was passed to `observe`, and
// of nothing written before, whatever else observed the store by then. Every
// record is numbered when it is noted, and again when it comes to stand for a
// later write too, and a handler is kept with the number that was reached
// when it came: it hears of the records with a higher one.

// What is kept for a store and for each of its fields are the variables of a
// function and not the members of a class: a minifier shortens their names.

type Handler = (value: any, changes: Change[]) => void

/** Everything that observes one store. */
export interface Watching {
  observe(path: string | readonly string[], handler: Handler): () => void
  /** What was noted and not delivered yet is dropped. */
  drop(): void
  /** Call the handlers with what was noted. */
  deliver(): void
  /** The store was disposed of, as a component is: nothing below its fields is followed until it is observed again. */
  sleep(): void
}

/** Handlers, each with the number the records had reached when it came. */
type Bucket = Map<Handler, number>

/** A field that is followed. `behind` goes down from the field again, and lets go of what is no longer reached. */
interface Field extends Sub {
  /** The handlers of the field. */
  on: Bucket
  behind(): void
}

/**
 * Where a Map, Set or Date was found: the object that has it, and under which
 * key, as a record names them. None for what the field itself has, and for
 * what an array has.
 */
type Up = { row: object; field: PropertyKey } | undefined

// The number of each record, and the last one given.
const numbers = new WeakMap<Change, number>()
let count = 0

// What calls the handlers of each store whose handlers wait to be called.
const waiting = new Set<() => void>()

/** Call the handlers of every store that wait to be called. */
export function deliverAll(): void {
  if (waiting.size) for (const deliver of [...waiting]) deliver()
}

// They are called when a flush begins, before any reader runs: see `slots`.
links.first = deliverAll
links.waits = () => waiting.size > 0

/** True when `prop` of `self` is a getter of its class. */
export function _isGetter(self: object, prop: string): boolean {
  for (let o = self; o; o = protoOf(o)) {
    const d = describe(o, prop)
    // A key of the store itself is a field, also where it has an accessor.
    if (d) return o !== self && !!d.get
  }
  return false
}

function watch(k: Kept): Watching {
  const raw = k.obj as Record<string, unknown>
  // The store as the application has it: what a handler of the whole store receives.
  const self = k.proxy!
  // What a record names as its `target`. A store the compiler wrote out as a
  // lean one is read as the application has it.
  const target = (!PAGE && k.root === 1 ? self : raw) as Record<string, unknown>
  // The `Store` class gives a burst of plain updates of one field as one record.
  const coalesce = PAGE || k.root === 2
  // What a handler of `prop` receives: what a read of the store gives, the one value of an object.
  const read = (prop: string): unknown => handOut(target[prop])
  const fields = new Map<string, Field>()
  // The handlers of the whole store, under no name, and those of each getter:
  // they are called after every change of the store.
  const root: Bucket = new Map()
  const wide = new Map([['', root]])
  // The fields something was taken out of, each by its `behind`: what it follows may no longer be reached.
  const stale = new Set<() => void>()
  let pending: Map<string, Change[]> | undefined
  // The number the records had reached when the first of `pending` was noted.
  let floor = 0
  // A handler came while records waited.
  let came = false
  // Every field is followed: something observes the whole store, or a getter of it.
  let whole = false
  // See `sleep`.
  let asleep = false

  const makeField = (prop: string): Field => {
    // Every object reached from the field, with where it was found.
    let seen = new Map<object, Up>()
    // What the field has, itself.
    let current: unknown
    // The last record of a write of the field itself, among those the plain `Store` merges.
    let mine: Change | undefined

    // Follow `val`, found at `at`, and everything in it. `old`: what was followed before a fresh walk.
    const reach = (val: unknown, at?: Up, old?: Map<object, Up>): void => {
      const stack: unknown[] = []
      const add = (item: unknown): void => {
        if (isObject(item)) stack.push(item, at)
      }
      add(val)
      while (stack.length) {
        at = stack.pop() as Up
        const raw = behind(stack.pop()) as Record<PropertyKey, unknown>
        const simple = plain(raw)
        if (seen.has(raw) || (!simple && !links.reports?.(raw))) continue
        seen.set(raw, at)
        if (!old?.has(raw)) listen(keep(raw), ALL, field)
        // What a Map or Set keeps counts as sitting where the collection sits.
        if (simple) at = undefined
        const kind = isArray(raw) ? Array : raw instanceof Map ? Map : raw instanceof Set && Set
        // The methods of a Map or Set that is followed are not the ones of the language.
        if (kind) kind.prototype.forEach.call(raw as any, add)
        else if (simple) {
          for (const key of keysOf(raw)) {
            try {
              const item = raw[key]
              // Only a store that the compiler wrote out says where a write was.
              if (isObject(item)) stack.push(item, PAGE ? 0 : { row: raw, field: key })
            } catch {
              // A getter of the application can throw.
            }
          }
        }
      }
    }

    // Go down from the field again, and let go of what is no longer reached:
    // of everything, when the field or the store is not followed any more.
    const walk = (): void => {
      const old = seen
      seen = new Map()
      stale.delete(walk)
      // A store that keeps its fields itself has an accessor for each: no binding follows what that reads.
      if (!field.dead && !asleep) {
        reach((current = behind(untrack(() => (owns(raw, prop) ? raw[prop] : undefined)))), undefined, old)
      }
      old.forEach((_up, obj) => {
        if (!seen.has(obj)) unlisten(keep(obj), ALL, field)
      })
    }

    const now = (w: Write): void => {
      const { obj, old, value, how, method } = w
      // The field itself was written, not something below it.
      const own = obj === k.obj
      if (!own) {
        if (asleep) return
        if (stale.has(walk)) walk()
        if (!seen.has(obj)) return
      }
      const at = seen.get(obj)
      const array = isArray(obj)
      const deleted = how === 1

      // The record of the write. The plain `Store` gives less than the
      // compiled stores: not where the write was, nor that a key below the
      // field was deleted.
      let change: Partial<Change>
      // A Map, Set or Date changed in place: the one the field has, or one under a key of an object.
      if (how === 2) change = (!coalesce && at) || {}
      else if (array && obj === current && !(deleted && coalesce)) change = changeOf(w)
      else {
        change = own || array || coalesce || deleted ? {} : { row: obj, field: w.key }
        // A method that ran on an array below what the field has is only named as a change.
        if (!method) {
          change.previousValue = old
          if (!deleted) change.newValue = value
          if (deleted ? own || !coalesce : own && w.defined && w.add) change.type = deleted ? 'delete' : 'add'
        }
      }

      // What came in is followed from now on. What went out may be gone.
      if (own) current = behind(value)
      if (!asleep) {
        if (method) {
          const args = w.args!
          // What a splice puts in comes after its first two arguments. Of
          // the others, those that put something in make the array longer.
          let i = method === 'splice' ? 2 : w.after! > w.before! ? 0 : args.length
          for (; i < args.length; i++) reach(args[i])
        } else if (how === 2) {
          // It is gone through anew.
          seen.delete(obj)
          reach(obj, at)
        } else if (isObject(value)) reach(value, PAGE || own || array ? undefined : { row: obj, field: w.key! })
        if (
          method
            ? method === 'pop' || method === 'shift' || method === 'splice'
            : how === 2 || isObject(old) || w.result
        )
          stale.add(walk)
      }

      if (!pending) {
        pending = new Map()
        floor = count
      }
      const list = pending.get(prop)
      let last = list?.[list.length - 1]
      if (coalesce && !change.type && !change.aipu && last?.type === 'update' && !last.aipu) {
        // The record stands for this write too. It says what the field had
        // before the first write and has after the last.
        if (own) {
          if (last !== mine) last.previousValue = change.previousValue
          last.newValue = change.newValue
        }
      } else {
        last = { prop, pathParts: [prop], type: 'update', target, ...change } as Change
        if (list) list.push(last)
        else pending.set(prop, [last])
        if (!waiting.has(deliver)) {
          waiting.add(deliver)
          queueMicrotask(deliver)
        }
      }
      numbers.set(last, ++count)
      if (own) mine = last
    }

    // It has no `run`: that is not used for a reader with `now`.
    const field = { on: new Map(), now, behind: walk } as unknown as Field
    return field
  }

  const fieldOf = (prop: string): Field => {
    let field = fields.get(prop)
    if (!field) {
      fields.set(prop, (field = makeField(prop)))
      listen(k, prop, field)
      field.behind()
    }
    return field
  }

  const followAll = (): void => keysOf(raw).forEach(fieldOf)

  const keys = {
    // A field came to be on a store that is observed as a whole.
    now(w: Write) {
      const key = w.key
      if (typeof key === 'string' && !fields.has(key) && w.how !== 1) fieldOf(key).now!(w)
    },
    // A field that came silently is followed like the others.
    behind() {
      if (whole) followAll()
    },
  } as unknown as Sub

  // Fields that nothing observes any more are let go.
  const trim = (): void => {
    for (const bucket of wide.values()) if (bucket.size) return
    whole = false
    unlisten(k, KEYS, keys)
    fields.forEach((field, prop) => {
      if (field.on.size) return
      field.dead = true
      field.behind()
      unlisten(k, prop, field)
      fields.delete(prop)
    })
  }

  // Follow what is below the fields, or let go of it.
  const rest = (on: boolean): void => {
    asleep = on
    fields.forEach((field) => field.behind())
  }

  const deliver = (): void => {
    waiting.delete(deliver)
    const noted = pending
    if (!noted) return
    const late = came
    const from = floor
    pending = undefined
    came = false
    stale.forEach((walk) => walk())

    // Call the handlers of `bucket` with `changes`: one that came while
    // records waited, with those noted since. When there is such a one, each
    // handler of a field gets what the field has by then.
    const fire = (bucket: Bucket, value: unknown, changes: Change[], prop?: string): void => {
      for (const [handler, since] of [...bucket]) {
        // One that an earlier handler of this round took out is not called.
        if (!bucket.has(handler)) continue
        const heard = since > from ? changes.filter((change) => numbers.get(change)! > since) : changes
        // One that throws does not keep the others from running.
        try {
          if (heard.length) handler(late && prop ? read(prop) : value, heard)
        } catch (error) {
          reportError(error)
        }
      }
    }

    const all: Change[] = []
    const any = root.size || wide.size > 1
    noted.forEach((changes, prop) => {
      if (any) for (const change of changes) all.push(change)
      const on = fields.get(prop)?.on
      if (on?.size) fire(on, late || read(prop), changes, prop)
    })
    if (!all.length) return
    wide.forEach((bucket, prop) => {
      if (!bucket.size) return
      let value: unknown = self
      try {
        if (prop) value = read(prop)
      } catch {
        return
      }
      fire(bucket, value, all)
    })
  }

  return {
    observe(path, handler) {
      if (asleep) rest(false)
      const [prop, ...tail] = typeof path === 'string' ? path.split('.') : (path ?? [])
      if (!prop && path?.length) return () => {}
      if (tail.length) {
        const fn = handler
        // A path that ends early gives nothing: what was there is gone.
        handler = (value, changes) =>
          fn(
            tail.reduce((at, key) => at?.[key], value),
            changes,
          )
      }
      // What a getter returns can come from any field.
      const every = !prop || _isGetter(raw, prop)
      let bucket = every ? wide.get(prop || '') : fieldOf(prop).on
      if (!bucket) wide.set(prop, (bucket = new Map()))
      if (!bucket.has(handler)) {
        bucket.set(handler, count)
        if (pending) came = true
      }
      if (every && !whole) {
        whole = true
        followAll()
        listen(k, KEYS, keys)
      }
      let on: Bucket | undefined = bucket
      return () => {
        if (on?.delete(handler)) trim()
        // The same handler can have come again since.
        on = undefined
      }
    },
    drop() {
      pending = undefined
      came = false
    },
    deliver,
    sleep: () => rest(true),
  }
}

/** What observes the store of `k`, made when nothing did. */
export function watching(k: Kept): Watching {
  return (k.watch ??= watch(k))
}
