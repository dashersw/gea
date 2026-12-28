import { linkKeys } from './key-traps'
import { Kept } from './kept'
import { links } from './links'
import { ALL, KEYS, tell } from './slots'
import {
  behind,
  describe,
  extensible as isExtensible,
  is,
  isArray,
  isObject,
  looseCopy,
  namesOf,
  ownKeys,
  owns,
  protoOf as getPrototypeOf,
  same,
} from './store-helpers'
import { handOut, standIn, taken } from './values'
import { ranAgain, readAgain, track, untrack } from './with-tracking'

// The value of an object that is closed, or that has a key that cannot be
// written: see `values`.
//
// The language holds a proxy to its target: a key of the target that can be
// neither written nor reconfigured has to be answered with the value the
// target has under it, and a target that takes no new key has to be
// described as it is. Over the object itself, the value could not hand out
// an object that such a key holds as every store hands it out.
//
// So the value of an object that has such a key, or that is closed (frozen,
// sealed, or made to take no new key), is made over a copy that is not bound
// so: `looseCopy`. The traps read and write the object. Where the language
// asks the copy, the copy is made like the object first, holding what a read
// hands out: when a key is described, when the keys of a closed object are
// listed, when the value is asked whether it is closed.
//
// An object can come to have such a key after its value was made. Through
// that value, the key is given what a read hands out for what it holds, on
// its way to being fixed: the object and what is inside it are followed as
// before, by the same value. Behind it, through the object the application
// made, the key holds the object itself, and that is all the value made
// before can give for it. A new value is made then, over a copy, and is what
// the stores hand out for the object from there on.
//
// A build carries this part where a module of the application names what
// closes an object or defines a key: see `links`.

const { defineProperty, preventExtensions, setPrototypeOf } = Reflect

/** True for a key that holds a value and can be neither written nor reconfigured. */
function fixed(d: PropertyDescriptor | undefined): boolean {
  return !!d && 'value' in d && !d.writable && !d.configurable
}

/** True when one of the keys of `obj` is fixed and holds an object. */
function anyFixed(obj: object): boolean {
  const list = isArray(obj) && obj
  const keys = list || namesOf(obj)
  for (let i = 0; i < keys.length; i++) {
    // An item of an array that is no object needs no look at its key.
    if (!list || isObject(list[i])) {
      const d = describe(obj, list ? i : keys[i])
      if (fixed(d) && isObject(d!.value)) return true
    }
  }
  return false
}

/** What a read of `prop` gives through the value of `k` made over `t`, where a read would hand out `out`. */
function given(k: Kept, t: object, prop: string, out: unknown): unknown {
  const d = describe(t, prop)
  if (!fixed(d) || d!.value === out) return out
  // The key was fixed behind this value and holds the object itself. Whoever
  // reads now is given that object, and runs again: a read from where it got
  // this value gives the new one.
  if (t === k.obj && !k.copy && !k.root && behind(d!.value) === d!.value) {
    standIn(k, true)
    readAgain(k.obj)
  }
  return d!.value
}

/** The copy `t` loses the key `prop` when `obj` does not have it. */
function drop(t: object, obj: object, prop: PropertyKey): void {
  if (t !== obj && !owns(obj, prop)) Reflect.deleteProperty(t, prop)
}

// The key `prop` of the copy `t` is made what `obj` has under it now,
// holding what a read hands out. `read`: the key is being read. There is
// nothing to do where the value is made over the object itself.
function match(t: object, obj: object, prop: PropertyKey, read?: boolean): void {
  if (t === obj) return
  const d = describe(obj, prop)
  if (!d) return drop(t, obj, prop)
  const value = d.value
  if (typeof prop !== 'symbol' && isObject(value)) d.value = read ? handOut(value) : untrack(() => handOut(value))
  defineProperty(t, prop, d)
}

/** The copy `t` loses every key that `obj` does not have. */
function trim(t: object, obj: object): void {
  for (const key of ownKeys(t)) drop(t, obj, key)
}

/** The copy `t` is made like `obj`, which is closed, key by key, and is closed as well. */
function close(t: object, obj: object): void {
  trim(t, obj)
  // The indexes of an array come before its length, which can be fixed.
  for (const key of ownKeys(obj)) match(t, obj, key)
  setPrototypeOf(t, getPrototypeOf(obj))
  preventExtensions(t)
}

/** An object that is closed, or has a key that cannot be written, is handed out by the stores from now on. */
export function linkClosed(): void {
  if (links.copy) return
  // The traps of that part are among the ones this one goes on from.
  linkKeys()
  links.copy = looseCopy
  links.fixed = anyFixed
  links.given = given
  links.again = ranAgain
  const traps = Kept.prototype
  // What the traps do over the object itself.
  const { set, deleteProperty, has, ownKeys: keysOf, getOwnPropertyDescriptor: describeKey } = traps
  // The traps that only an object of this kind needs, the two that close an
  // object or define a key of it through its value, and what the other traps
  // do where the value is made over a copy.
  Object.assign(traps, {
    // `Object.defineProperty`, or a class field that is declared once something
    // reads the store. `d` is made for this call: it can be written.
    defineProperty(this: Kept, t: object, prop: string | symbol, d: PropertyDescriptor): boolean {
      const { obj, arr } = this
      // A field of a store or a component.
      const field = !!this.root && t === obj
      const named = typeof prop !== 'symbol'
      const before = describe(obj, prop)
      if ((named || field) && 'value' in d) d.value = taken(d.value)
      if (named && t === obj && !field && !fixed(before) && !('get' in d || 'set' in d)) {
        const after = { ...before, ...d }
        if (!after.writable && !after.configurable) {
          // The key is fixed from now on: it gets what a read hands out.
          const out = handOut(after.value)
          if (out !== after.value) d.value = out
        }
      }
      if (!defineProperty(obj, prop, d)) return false
      match(t, obj, prop)
      if (named) {
        const now = describe(obj, prop)!
        const old = before?.value
        const value = now.value
        // Whether a key can be written or removed is not what it gives.
        if (
          !before ||
          !('value' in before && 'value' in now) ||
          !(field ? same(old, value) : is(behind(old), behind(value)))
        ) {
          const add = !arr && !before
          tell(this, arr ? ALL : prop, { obj, key: prop, old, value, add, defined: field }, add)
        }
      }
      return true
    },
    isExtensible(this: Kept, t: object): boolean {
      const obj = this.obj
      if (isExtensible(t) && !isExtensible(obj)) close(t, obj)
      return isExtensible(t)
    },
    preventExtensions(this: Kept, t: object): boolean {
      const obj = this.obj
      const done = preventExtensions(obj)
      if (t === obj) this.shut = true
      else if (done) close(t, obj)
      return done
    },
    getPrototypeOf(this: Kept): object | null {
      return getPrototypeOf(this.obj)
    },
    setPrototypeOf(this: Kept, t: object, proto: object | null): boolean {
      return setPrototypeOf(this.obj, proto) && setPrototypeOf(t, proto)
    },
    set(this: Kept, t: object, prop: string | symbol, value: unknown, receiver: unknown): boolean {
      const done = set.call(this, t, prop, value, receiver)
      match(t, this.obj, prop)
      return done
    },
    deleteProperty(this: Kept, t: object, prop: string | symbol): boolean {
      const done = deleteProperty.call(this, t, prop)
      if (done) drop(t, this.obj, prop)
      return done
    },
    has(this: Kept, t: object, prop: string | symbol): boolean {
      drop(t, this.obj, prop)
      return has.call(this, t, prop)
    },
    ownKeys(this: Kept, t: object): (string | symbol)[] {
      const keys = keysOf.call(this, t)
      // A copy that is open can be said to have any key. One that is closed is
      // asked for its own: a key the object lost is taken out of it.
      if (t === this.obj || isExtensible(t)) return keys
      trim(t, this.obj)
      return ownKeys(t)
    },
    getOwnPropertyDescriptor(this: Kept, t: object, prop: string | symbol): PropertyDescriptor | undefined {
      const { obj, arr } = this
      if (t === obj) return describeKey.call(this, t, prop)
      // The copy holds what a read hands out under every key.
      const named = typeof prop !== 'symbol'
      if (named) track(this, arr ? ALL : KEYS)
      match(t, obj, prop, true)
      const d = describe(t, prop)
      if (named && d && 'value' in d) track(this, arr ? ALL : prop)
      return d
    },
  })
}
