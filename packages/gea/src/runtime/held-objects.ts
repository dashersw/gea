import { keptOf } from './kept'
import { links } from './links'
import { ALL, keep, tell } from './slots'
import {
  CLOSED,
  behind as objectOf,
  define,
  describe,
  extensible,
  hidden,
  is,
  namesOf,
  owns,
  protoOf as getPrototypeOf,
  rawValue,
  same,
} from './store-helpers'
import { GEA_PROXY_RAW } from './symbols'
import { handOut, taken } from './values'
import { trackRead } from './with-tracking'

// A Map, a Set and a Date keep their data in internal slots, so no proxy trap
// sees a read or a change made through their methods. What such an object
// keeps is one slot of it: a binding that reads it subscribes to the object,
// and a method that changes it tells whoever did.
//
// The object stays the one the application stored, with the prototype it
// had: it gains hidden methods of its own in front of the ones that change
// it, which tell after those ran, and in front of the ones that read what a
// Map or Set keeps, which note the read and hand out a plain object or an
// array kept in it as every store does.
//
// A Date is read through too many methods to stand in front of each. The
// read is noted where a store hands the Date out. One taken out before a
// binding runs, and read inside it, is not followed.
//
// A Map, Set or Date that takes no new property, a frozen one, cannot gain
// those methods, and what it keeps can change all the same. A store hands
// out a stand-in for it, as it does for a plain object: one that gives the
// same methods, run on the object itself. See `closed`.
//
// A build carries this part where a module of the application makes a Map,
// a Set or a Date: see `links`.

type Method = (...args: unknown[]) => unknown

/** What there is to know of Maps, of Sets, or of Dates. */
interface Kind {
  proto: object
  /** What stands in front of each method, by its name. */
  fronts: Map<PropertyKey, PropertyDescriptor>
}

function kindOf(value: object): Kind | undefined {
  if (value instanceof Map) return MAP
  if (value instanceof Set) return SET
  if (value instanceof Date) return DATE
}

// The method that `front` stands in front of. It is looked up when `front`
// is called, so a subclass keeps its own.
function behind(self: object, name: PropertyKey, front: Method): Method {
  let method = front
  while (method === front) method = (self = getPrototypeOf(self))[name]
  return method
}

function has(self: object, key: unknown): boolean {
  return (kindOf(self)!.proto as Set<unknown>).has.call(self, key)
}

// A Map or Set keeps the objects themselves, as every field does. A key can
// come as the value a store hands out for one of them: one read out of it
// and given back. One that the application filled before a store had it can
// keep such values, and is asked for them by the objects as well. `add`: the
// key goes in when it is not there, and is the object itself then.
function keyIn(self: object, key: unknown, add: boolean): unknown {
  if (!key || typeof key !== 'object' || has(self, key)) return key
  const raw = objectOf(key)
  if (raw !== key) return add || has(self, raw) ? raw : key
  const value = keptOf(key)?.proxy
  return value && has(self, value) ? value : key
}

// What every iterator inherits, with the methods the engine has for them.
const ITERATOR = getPrototypeOf(getPrototypeOf([][Symbol.iterator]())) as object

// `from` steps through what a Map or Set keeps. `pair`: each step is a key and
// a member, or a member of a Set twice.
function handing(from: Iterator<unknown>, pair: number): unknown {
  return {
    __proto__: ITERATOR,
    next() {
      // The step and the pair in it are made for this call: both can be written.
      const step = from.next()
      if (!step.done) {
        if (pair) {
          const entry = step.value as unknown[]
          // A key that is an object is handed out as a member is.
          entry[0] = handOut(entry[0])
          entry[1] = handOut(entry[1])
        } else step.value = handOut(step.value)
      }
      return step
    },
  }
}

// Another Set, or what is like one, as a Set that has the objects themselves
// is given it: its members come as the objects.
function likeSet(other: unknown): unknown {
  if (!other || typeof other !== 'object') return other
  const from = other as { size: number; has(key: unknown): boolean; keys(): Iterator<unknown> }
  return {
    get size() {
      return from.size
    },
    has: (key: unknown) => from.has(key),
    keys() {
      const keys = from.keys()
      return {
        next() {
          const step = keys.next()
          return step.done ? step : { value: objectOf(step.value) }
        },
      }
    },
  }
}

// What stands in front of the method `name`: one function for each, shared by
// every object. `does` says what the method does, in an order that puts what
// is alike side by side:
//
//   -1  `size`, which is no method but a getter
//    0  steps through the members or the keys    1  steps through pairs of them
//    2  `forEach`
//    3  takes another Set: `union`, `isSubsetOf` and the like
//    4  `has`
//    5  `get`
//    6  `getOrInsertComputed`    7  `getOrInsert`
//    8  `set`
//    9  `add` and `clear`
//   10  `delete`
//   11  sets a Date
//
// Up to 7 it reads what the object keeps, from 6 on it can change it. 6 to 9
// put in the key they are given, 6 to 8 a value under it. 5 to 7 give one.
//
// `size` tells whether a method changed the object: how many a Map or Set
// keeps, the time of a Date.
function front(name: PropertyKey, does: number, size: (this: object) => number): PropertyDescriptor {
  if (does < 0) {
    return {
      get(this: object): number {
        trackRead(this, ALL)
        return size.call(this)
      },
      configurable: true,
    }
  }
  const value = function (this: object, ...args: any[]): unknown {
    const method = behind(this, name, value)
    if (does < 8) trackRead(this, ALL)
    if (does < 2) return handing(method.call(this) as Iterator<unknown>, does)
    if (does < 3) {
      return method.call(this, (member: unknown, key: unknown) => {
        const handed = handOut(member)
        // A Set gives the member as the key as well.
        args[0].call(args[1], handed, is(key, member) ? handed : handOut(key), this)
      })
    }
    if (args.length && does < 11) args[0] = does < 4 ? likeSet(args[0]) : keyIn(this, args[0], does > 5 && does < 10)
    if (args.length > 1 && does > 5 && does < 9) {
      const given = args[1]
      args[1] = does < 7 && typeof given === 'function' ? (key: unknown) => taken(given(handOut(key))) : taken(given)
    }
    const before = does > 5 && size.call(this)
    // Replacing the value of an existing key leaves the size as it was.
    const replaced = does === 8 && has(this, args[0]) && !is(Map.prototype.get.call(this, args[0]), args[1])
    const result = method.apply(this, args)
    if (replaced || (does > 5 && !same(size.call(this), before))) {
      const k = keptOf(this)
      if (k) tell(k, ALL, { obj: this, how: 2 })
    }
    // A Set made of this one has what a read hands out.
    if (does < 4) return result instanceof Set ? new Set(Array.from(result, handOut)) : result
    return does > 4 && does < 8 ? handOut(result) : result
  }
  return { value, writable: true, configurable: true }
}

// The methods that are stood in front of, by what each does: the names at
// one place do the same, and the first place is -1. See `front`.
const DOES =
  'size,keys values,entries,forEach,union intersection difference symmetricDifference isSubsetOf isSupersetOf isDisjointFrom,has,get,getOrInsertComputed,getOrInsert,set,add clear,delete'.split(
    ',',
  )

/**
 * The methods of `proto` that this engine has among those, each with what
 * stands in front of it. `pairs`: what stepping through a Map or a Set
 * gives, 1 for pairs. None for a Date: every method that sets it is one.
 */
function kind(proto: any, pairs?: number): Kind {
  const fronts: Kind['fronts'] = new Map()
  const size = describe(proto, 'size')?.get ?? proto.getTime
  const put = (name: PropertyKey, does: number): void => {
    if (name in proto) fronts.set(name, front(name, does, size))
  }
  if (pairs === undefined) {
    for (const name of namesOf(proto)) if (name.startsWith('set')) put(name, 11)
  } else {
    DOES.forEach((names, i) => names.split(' ').forEach((name) => put(name, i - 1)))
    put(Symbol.iterator, pairs)
  }
  return { proto, fronts }
}

const MAP = kind(Map.prototype, 1)
const SET = kind(Set.prototype, 0)
const DATE = kind(Date.prototype)

const FRONTED = Symbol()

/**
 * `value` tells of its changes from now on, when it is a Map, a Set or a
 * Date that can take the methods for it. Returns true for one that does.
 */
export function reports(value: object): boolean {
  if ((value as { [FRONTED]?: boolean })[FRONTED]) return true
  const kind = kindOf(value)
  if (!kind || !extensible(value)) return false
  kind.fronts.forEach((method, name) => {
    // A method the object defines itself stays as it is.
    if (!owns(value, name)) define(value, name, method)
  })
  hidden(value, FRONTED, true)
  return true
}

// The stand-in for `obj`, a Map, Set or Date that takes no new property. A
// method is given as one that runs on `obj`, whoever it is called on: the
// data is in `obj`, where only `obj` itself reaches it.
function closed(obj: any, fronts: Kind['fronts']): object {
  // The methods handed out, each with what it was made from.
  const made = new Map<PropertyKey, [from: Method, bound: Method]>()
  return new Proxy(obj, {
    get(_t, prop) {
      if (prop === GEA_PROXY_RAW) return obj
      if (prop === CLOSED) return true
      // A key of its own is given as it is: a method the object defines stays.
      if (owns(obj, prop)) return obj[prop]
      const front = fronts.get(prop)
      if (front?.get) return front.get.call(obj)
      const method = front ? front.value : obj[prop]
      if (typeof method !== 'function' || prop === 'constructor') return method
      // A method that has nothing in front of it reads: the read is noted here.
      if (!front) trackRead(obj, ALL)
      let known = made.get(prop)
      if (!known || known[0] !== method) made.set(prop, (known = [method, method.bind(obj)]))
      return known[1]
    },
  })
}

/**
 * A store hands out `value`, which is no plain object. The running binding
 * follows what a Map, Set or Date keeps, and one of those that cannot take
 * the methods for it comes as its stand-in.
 */
export function held<V extends object>(value: V): V {
  if (reports(value)) {
    trackRead(value, ALL)
    return value
  }
  const kind = kindOf(value)
  if (!kind) return value
  // The stand-in itself can be what a field holds.
  const obj = rawValue(value)
  trackRead(obj, ALL)
  return (keep(obj).proxy ??= closed(obj, kind.fronts)) as V
}

/** A Map, a Set and a Date that a store has are followed from now on. */
export function linkHeld(): void {
  links.held = held
  links.reports = reports
}
