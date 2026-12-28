import { Kept } from './kept'
import { ALL, KEYS, tell } from './slots'
import { describe, owns } from './store-helpers'
import { handOut, type Bag } from './values'
import { track } from './with-tracking'

// What a value of the stores does when a key of it is deleted, and when one
// key is asked about by itself: `Object.hasOwn`, `hasOwnProperty`, the
// descriptor of a key. A build carries this part where a module does one of
// the two: see the compiler's `runtime` option. Which keys an object has,
// and whether a key is `in` it, are answered without it.

/** The values of the stores answer for a key that is deleted or described, from now on. */
export function linkKeys(): void {
  const traps = Kept.prototype
  if (traps.getOwnPropertyDescriptor) return

  traps.deleteProperty = function (this: Kept, _t: object, prop: string | symbol): boolean {
    const obj = this.obj as Bag
    const own = typeof prop !== 'symbol' && owns(obj, prop)
    const old = own && obj[prop]
    const gone = Reflect.deleteProperty(obj, prop)
    if (gone && own) tell(this, this.arr ? ALL : prop, { obj, key: prop, old, how: 1 }, !this.arr)
    return gone
  }

  traps.getOwnPropertyDescriptor = function (this: Kept, _t: object, prop: string | symbol) {
    const arr = this.arr
    const d = describe(this.obj, prop)
    if (typeof prop !== 'symbol') {
      track(this, arr ? ALL : KEYS)
      // What describes a key says what the key holds: that is a read of it,
      // and it gives what a read hands out. A key that is fixed holds that already.
      if (d && 'value' in d) {
        // The keys of a store are asked one by one for whether they are listed:
        // whoever asks for the keys is told of a key, not of what a field has.
        if (!this.root) track(this, arr ? ALL : prop)
        if (d.configurable || d.writable) d.value = handOut(d.value)
      }
    }
    return d
  }
}
