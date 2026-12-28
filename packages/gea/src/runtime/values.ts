import { isClassConstructorValue } from './class-constructor'
import { carry, Kept, keptOf, recordFor } from './kept'
import { links, listStores, missing } from './links'
import { PAGE } from './page'
import { ALL, KEYS, tell } from './slots'
import { behind, describe, extensible, isArray, ownKeys, owns, plain, same, withoutProxies } from './store-helpers'
import { GEA_PROXY_RAW, GEA_STORE_ROOT } from './symbols'
import { track } from './with-tracking'

// The value the stores hand out for a plain object or an array, and the
// store or the component itself as the application has it: see `kept`.
//
// It is a proxy with a trap for each thing that can be done to an object:
// read a key, write one, delete one, ask whether a key is there, list the
// keys. A read notes the slot for the binding that runs, and a write tells
// whoever read the slot: see `slots`. Every method of an array, a spread and
// `Object.assign` are made of those five, so they need nothing of their own.
// The traps are methods of the record of the object: see `kept`.
//
// The methods of an array that are told as one change, and the ones that
// search it, are a part of the runtime that a build carries where a module
// names one of them: see `array-methods`.
//
// A getter is code, not a slot. It runs with the value as `this`, so what it
// reads is noted like any other read.
//
// Two kinds of object need more than that, and a build carries the part of
// the runtime for each only where the page can have one: a Map, a Set or a
// Date (`held-objects`), and an object that is frozen, sealed or has a key
// that cannot be written (`closed`). Each names itself in `links`. The
// compiler reads every module of a build, the application's own and those
// of its dependencies, for what makes such an object. One that comes all
// the same, from outside the build, is handed out and kept as it is, like
// any object that is no plain one.

// See `page`: the compiler puts the answer in place of the name, so it is named where it is asked.
declare const __GEA_LIST_STORES__: unknown
declare const __GEA_HELD__: unknown
declare const __GEA_CLOSED__: unknown
declare const __GEA_METHODS__: unknown
declare const __GEA_STORE_CLASS__: unknown
declare const __GEA_ARRAY_STORES__: unknown
declare const __GEA_OBSERVE__: unknown
declare const __GEA_SSR__: unknown
declare const __GEA_WRITES__: unknown

export type Bag = Record<PropertyKey, unknown>
export type Method = (this: unknown, ...args: unknown[]) => unknown

/** The value every store hands out for the plain object or array `obj`. */
export function valueOf<T extends object>(obj: T): T {
  const k = recordFor(obj)
  const proxy = k.proxy
  // An object that was closed behind its value, through the object the
  // application has, is given a value that goes on handing out what is
  // inside it: see `given`.
  if (
    proxy &&
    (extensible(obj) || k.root || ((typeof __GEA_CLOSED__ === 'undefined' || !!__GEA_CLOSED__) && (k.copy || k.shut)))
  )
    return proxy as T
  return standIn(k) as T
}

/**
 * What a read that found `val` hands out. A plain object or an array comes
 * as its one value. A Map, a Set or a Date tells of its changes from now
 * on, and the running binding follows what it keeps.
 */
export function handOut<V>(val: V): V {
  if (!val || typeof val !== 'object') return val
  const raw = behind(val) as object
  if (plain(raw)) return valueOf(raw) as V
  return other(val as object) as V
}

// `val` is no plain object. A Map, a Set or a Date is given to the part of
// the runtime for them, in a build that has it. Anything else is handed out
// and kept as it is.
function other(val: object, kept?: number): object {
  if (typeof __GEA_HELD__ === 'undefined' || !!__GEA_HELD__) {
    const part = kept ? links.reports : links.held
    if (PAGE || part) return part!(val) as object
  }
  return val
}

/**
 * `value` as a field keeps it: the object itself, where it came as the
 * value a store hands out for one. A Map, a Set or a Date tells of its
 * changes from now on.
 */
export function taken<V>(value: V): V {
  if (!value || typeof value !== 'object') return value
  value = behind(value)
  // A plain object or an array is none of those.
  if (!plain(value)) other(value as object, 1)
  return withoutProxies(value)
}

// A list store that keeps its fields itself hands out the same values: see `links`.
if (
  typeof __GEA_METHODS__ === 'undefined' ||
  !!__GEA_METHODS__ ||
  (!PAGE && (typeof __GEA_LIST_STORES__ === 'undefined' || !!__GEA_LIST_STORES__))
)
  links.out = handOut
// The part for the methods of an array is carried without this module.
if (typeof __GEA_METHODS__ === 'undefined' || !!__GEA_METHODS__) links.taken = taken

// ── Writes ──────────────────────────────────────────────────────────────

/**
 * `value` is put under `prop` of `obj`, whose record is `k` when it has one.
 * `had`: the object has the key. A key that only the prototype has, as
 * `constructor`, is not a key of the object.
 */
export function assign(
  obj: Bag,
  k: Kept | undefined,
  prop: string,
  value: unknown,
  had: boolean = owns(obj, prop),
): void {
  const array = isArray(obj)
  value = taken(value)
  const old = obj[prop]
  // The key came to be. Not said of an array, which is one slot.
  let add: boolean | undefined
  // The length of an array was written: it can have lost what stood past its
  // new end. For whoever is called at the write itself: see `slots`.
  let result: boolean | undefined
  // What is written over itself is no change.
  if (had && same(old, value)) {
    // A store of that kind tells of an array that is assigned to the field that has it.
    if (
      PAGE ||
      !((typeof __GEA_ARRAY_STORES__ === 'undefined' || !!__GEA_ARRAY_STORES__) && k && k.root === 3 && isArray(value))
    )
      return
  } else {
    obj[prop] = value
    // An object that nothing read through a store has no reader: only a list store can show it.
    if (!k && !(!PAGE && (typeof __GEA_LIST_STORES__ === 'undefined' || !!__GEA_LIST_STORES__) && listStores.length))
      return
    if (array) {
      if (typeof __GEA_WRITES__ === 'undefined' || !!__GEA_WRITES__) result = prop === 'length'
    } else add = !had
  }
  tell(
    k,
    array ? ALL : prop,
    // What the write was, where a build has someone to hand it to.
    typeof __GEA_WRITES__ === 'undefined' || !!__GEA_WRITES__
      ? { obj, key: prop, old, value, add, result }
      : undefined!,
    add,
  )
}

// ── The value ───────────────────────────────────────────────────────────

/** Put `value` under `prop` of `obj` as its value in the stores would. No such value is made for it. */
export function storeSet(obj: object, prop: string | symbol, value: unknown): void {
  const raw = behind(obj) as Bag
  if (typeof prop === 'symbol') raw[prop] = value
  else assign(raw, keptOf(raw), prop, value)
}

// The language holds a proxy to its target: a key of the target that can be
// neither written nor reconfigured has to be answered with the value the
// target has under it, and a target that takes no new key has to be
// described as it is. Over the object itself, the value could not hand out
// an object that such a key holds as every store hands it out. The value of
// such an object is made over a copy: see `closed`.

// The traps of the value of a plain object or an array, and of a store or
// a component. `t` is what the value is made over: the object itself, or a
// copy of it for an object that is closed. See `closed`.
const traps = Kept.prototype

traps.get = function (this: Kept, t: object, prop: string | symbol, receiver: unknown): unknown {
  const obj = this.obj as Bag
  if (typeof prop === 'symbol') return prop === GEA_PROXY_RAW ? obj : obj[prop]
  const arr = this.arr
  track(this, arr ? ALL : prop)
  // A getter is code: it runs with the value as `this`, so what it reads
  // is noted like any other read.
  const val = Reflect.get(obj, prop, receiver)
  if (typeof val !== 'function') {
    const out = handOut(val)
    // A key that was fixed behind this value holds the object itself: see `closed`.
    return (typeof __GEA_CLOSED__ === 'undefined' || !!__GEA_CLOSED__) && out !== val && (PAGE || links.given)
      ? links.given!(this, t, prop, out)
      : out
  }
  // A method that changes an array or searches it: see `array-methods`.
  // Without that part a change is made of writes to the places of the
  // array, which is the same change. A search is not the same search.
  if (arr) {
    return (typeof __GEA_METHODS__ === 'undefined' || !!__GEA_METHODS__) && (PAGE || links.method)
      ? links.method!(this, prop, val as Method)
      : /ndexOf|includes/.test(prop)
        ? missing(prop)
        : val
  }
  // A method of a store or a component runs with it as `this`, wherever it is called from.
  return this.root &&
    !isClassConstructorValue(val) &&
    !(
      (PAGE || ((typeof __GEA_STORE_CLASS__ === 'undefined' || !!__GEA_STORE_CLASS__) && this.root === 2)) &&
      owns(obj, prop)
    )
    ? val.bind(receiver)
    : val
}

traps.set = function (this: Kept, _t: object, prop: string | symbol, value: unknown, receiver: unknown): boolean {
  const obj = this.obj as Bag
  if (typeof prop === 'symbol') {
    obj[prop] = value
    return true
  }
  // A setter is code as well: it runs with the value as `this`.
  const d = this.arr ? undefined : describe(obj, prop)
  // An object that inherits from this one is written to: the key is its own.
  if (receiver !== this.proxy || (d && !('value' in d))) return Reflect.set(obj, prop, value, receiver)
  // A setter of the class. A getter with none takes no write: a store of
  // the `Store` class says nothing, any other says so. The language finds
  // the getter or the setter a key has, wherever in the classes it is.
  const cls = obj as unknown as Record<'__lookupGetter__' | '__lookupSetter__', (key: string) => unknown>
  if (this.root && !d && (cls.__lookupGetter__(prop) || cls.__lookupSetter__(prop))) {
    const done = Reflect.set(obj, prop, value, receiver)
    // Only a store of another class answers for a write that was not taken.
    return PAGE || typeof __GEA_STORE_CLASS__ === 'undefined' || !!__GEA_STORE_CLASS__
      ? done || PAGE || this.root === 2
      : done
  }
  assign(obj, this, prop, value, this.arr ? undefined : !!d)
  return true
}

// A key is deleted, or asked about by itself (`hasOwn`, its descriptor), by
// the part `key-traps`: a build carries it where a module does one of the
// two. See `missing`.
if (!PAGE) traps.deleteProperty = (): boolean => missing('delete')

traps.has = function (this: Kept, _t: object, prop: string | symbol): boolean {
  if (typeof prop !== 'symbol') track(this, this.arr ? ALL : KEYS)
  return prop in this.obj
}

traps.ownKeys = function (this: Kept): (string | symbol)[] {
  track(this, this.arr ? ALL : KEYS)
  return ownKeys(this.obj)
}

// A store or a component defines the fields its class declares. A key of
// any other object that is defined, a key that is fixed, an object that is
// closed through its value: the part of the runtime for such objects puts
// its own traps here. See `closed`.
traps.defineProperty = function (this: Kept, _t: object, prop: string | symbol, descriptor: PropertyDescriptor) {
  // The part for closed objects has a trap of its own in place of this one.
  if (PAGE) return false
  if (!this.root) return missing('defineProperty')
  const obj = this.obj
  // Something reads the store or the component already: a class that
  // another one extends can be read before the fields of the other are
  // declared. Whoever read the field is told, as of a write to it.
  const read =
    typeof prop !== 'symbol' &&
    (this.by || this.all || ((typeof __GEA_OBSERVE__ === 'undefined' || !!__GEA_OBSERVE__) && this.watch))
  const before = read ? describe(obj, prop) : undefined
  if ('value' in descriptor) descriptor.value = taken(descriptor.value)
  const done = Reflect.defineProperty(obj, prop, descriptor)
  if (done && read) {
    const add = !before
    tell(this, prop, { obj, key: prop, old: before?.value, value: descriptor.value, add, defined: true }, add)
  }
  return done
}

traps.preventExtensions = function (): boolean {
  return !PAGE && missing('freeze')
}

// The value every store hands out for the object of `k`: made over the
// object itself, or over a copy of it. `copy`: over a copy in any case.
export function standIn(k: Kept, copy?: boolean): object {
  const obj = k.obj
  let t = obj
  // An object that is closed, or has a key that is fixed and holds an object.
  if (copy || !extensible(obj) || ((typeof __GEA_CLOSED__ === 'undefined' || !!__GEA_CLOSED__) && links.fixed?.(obj))) {
    // One that came from outside the build, to a build without the part for
    // such objects: it is handed out as it is.
    if (!PAGE && !((typeof __GEA_CLOSED__ === 'undefined' || !!__GEA_CLOSED__) && links.copy)) return (k.proxy = obj)
    t = k.copy = links.copy!(obj)
  }
  return (k.proxy = new Proxy(t, k))
}

/**
 * The store or component `raw` as the application has it. `kind`: 1 for one
 * the compiler wrote out, 3 for one of those that tells of an array assigned
 * to the field that has it, 2 for the `Store` class and what extends it.
 */
export function rootOf<S extends object>(raw: S, kind: number): S {
  const k = carry(raw, kind)
  // A server that renders pages has its own traps: see `ssr`.
  const proxy =
    !PAGE && (typeof __GEA_SSR__ === 'undefined' || !!__GEA_SSR__) && links.rootTraps
      ? (k.proxy = new Proxy(raw, links.rootTraps()))
      : standIn(k)
  if (
    (typeof __GEA_STORE_CLASS__ === 'undefined' ||
      !!__GEA_STORE_CLASS__ ||
      typeof __GEA_ARRAY_STORES__ === 'undefined' ||
      !!__GEA_ARRAY_STORES__) &&
    kind > 1
  )
    (raw as Bag)[GEA_STORE_ROOT] = proxy
  return proxy as S
}
