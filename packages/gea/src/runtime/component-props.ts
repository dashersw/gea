import type { Disposer } from './disposer'
import { GEA_KEEPS_NODES, GEA_SET_PROPS, GEA_SPREAD } from './internal-symbols'
import { keptOf } from './kept'
import { tell } from './slots'
import { define, describe, is, keysOf, ownKeys } from './store-helpers'
import { Tracker, trackRead } from './with-tracking'

// The props of a component are an object like any other: each prop is a
// slot of it. A binding that reads a prop the component can write to
// subscribes to that slot, and a write by the component tells it: see
// `slots`. What the parent has is followed through the thunk itself, which
// reads the parent's stores while the binding runs.

// A DOM child must keep its identity. Text children still follow the parent.
// A thunk that builds its nodes again when what it read changes, such as
// `{on ? <b /> : <i />}`, keeps them itself between two changes.
function memoizeNode(read: () => unknown) {
  if ((read as { [GEA_KEEPS_NODES]?: boolean })[GEA_KEEPS_NODES]) return read
  let node: Node | undefined
  return () => {
    if (node) return node
    const value = read()
    if (typeof (value as Node | undefined)?.nodeType === 'number') node = value as Node
    return value
  }
}

/** `disposer`: what the component of the props takes away when it goes. */
type Writer = (props: object, key: string, read: () => unknown, disposer?: Disposer) => void

// The compiler installs this on the class, leaving read-only components free of
// the local-write runtime. The instance method still receives the parent thunks.
export function classWriter(owner: object): Writer | undefined {
  return (owner.constructor as { [GEA_SET_PROPS]?: Writer })[GEA_SET_PROPS]
}

/** `disposer`: what the component that gets the props takes away when it goes. */
export function createComponentProps<P>(
  thunks: { [K in keyof P]: () => P[K] },
  writer?: Writer,
  disposer?: Disposer,
): P {
  const props: Record<string, unknown> = {}
  // Each prop is a getter over what the parent has: the object holds nothing,
  // and nothing marks it, which every row that is a component would pay for.
  for (const key in thunks) {
    const thunk = thunks[key]
    if (typeof thunk !== 'function') props[key] = thunk
    else (writer || defineReadOnly)(props, key, key === 'children' ? memoizeNode(thunk) : thunk, disposer)
  }
  // What `{...object}` gives the component, when its tag has one: see `spreadProps`.
  const spread = (thunks as { [GEA_SPREAD]?: (props: object, disposer?: Disposer) => object })[GEA_SPREAD]
  return (spread ? spread(props, disposer) : props) as P
}

/**
 * What `{...object}` gives a component: how the object is read, and the
 * names of the props written after it, which it does not replace.
 */
export type Spread = [read: () => unknown, after: readonly string[]]

/**
 * What a tag with `{...object}` hands its component under `GEA_SPREAD`: the
 * props, with what the objects give. Only a module that has such a tag names
 * this, so a build with none leaves it out.
 */
export function spreadProps(spreads: Spread[]): (props: object, disposer?: Disposer) => object {
  return (props, disposer) => withSpreads(props as Record<string, unknown>, spreads, disposer)
}

// The props of a component that was given `{...object}`. A prop that is read
// is looked for in the object at that moment, through the store that has
// the object: a key that comes later is found, and whoever read the prop
// runs again when the key or its value changes.
function withSpreads(props: Record<string, unknown>, spreads: Spread[], disposer?: Disposer): object {
  // How to read the object that gives `key`: the last one that has it,
  // unless a prop written after it has the name.
  const giver = (key: string): (() => unknown) | undefined => {
    for (let i = spreads.length - 1; i >= 0; i--) {
      if (spreads[i][1].includes(key)) return
      const from = spreads[i][0]()
      if (from && typeof from === 'object' && key in from) return spreads[i][0]
    }
  }
  const given = (key: string): unknown => {
    const read = giver(key)
    return read ? (read() as Record<string, unknown>)[key] : undefined
  }
  // The props the component wrote to: it keeps its own value of each.
  let own: Set<string> | undefined
  return new Proxy(props, {
    get(target, key, receiver) {
      if (typeof key === 'symbol' || own?.has(key)) return Reflect.get(target, key, receiver)
      const read = giver(key)
      if (!read) return Reflect.get(target, key, receiver)
      // The component can come to write to the prop: whoever read it is told then.
      trackRead(target, key)
      return (read() as Record<string, unknown>)[key]
    },
    set(target, key, value) {
      if (typeof key !== 'symbol' && !own?.has(key) && giver(key)) {
        ;(own ??= new Set()).add(key)
        defineComponentProp(target, key, () => given(key), disposer)
      }
      return Reflect.set(target, key, value)
    },
    has(target, key) {
      return key in target || (typeof key !== 'symbol' && !!giver(key))
    },
    ownKeys(target) {
      const keys = new Set<string | symbol>(ownKeys(target))
      for (let i = 0; i < spreads.length; i++) {
        const from = spreads[i][0]()
        if (from && typeof from === 'object') for (const key of keysOf(from)) keys.add(key)
      }
      return Array.from(keys)
    },
    getOwnPropertyDescriptor(target, key) {
      if (typeof key !== 'symbol' && !own?.has(key)) {
        const read = giver(key)
        if (read) {
          // A getter, as every prop is.
          return { enumerable: true, configurable: true, get: () => given(key) }
        }
      }
      return Reflect.getOwnPropertyDescriptor(target, key)
    },
  })
}

export function defineReadOnly(props: object, key: string, get: () => unknown): void {
  define(props, key, { enumerable: true, configurable: true, get })
}

export function propWriter(...keys: string[]): Writer {
  return (props, key, read, disposer) =>
    (keys.length && !keys.includes(key) ? defineReadOnly : defineComponentProp)(props, key, read, disposer)
}

// The compiler has a name for each kind of component. Both write alike.
export { propWriter as localWriter }

// Function components may be called through mount or an imported direct
// factory. Both pass an object with configurable getters.
export function writeProp(props: object, disposer: Disposer | undefined, key: string): void {
  const read = describe(props, key)?.get
  if (read) defineComponentProp(props, key, read, disposer)
}

export function writeProps(props: object, disposer: Disposer | undefined, ...keys: string[]): void {
  for (const key of keys.length ? keys : keysOf(props)) writeProp(props, disposer, key)
}

/**
 * A child can replace a supplied value without writing through to its parent.
 * Keep reading the parent while shadowed so tracked bindings stay subscribed.
 * Only allocate local state for a prop the child actually writes.
 *
 * The value of the child stands until the parent has another. A parent that
 * makes an object anew at each read, `o={{ t: store.label }}` or
 * `rows={store.rows.filter(shown)}`, has another when what it read to make
 * it changes, not at each read: see `slots`.
 */
function defineComponentProp(props: object, key: string, read: () => unknown, disposer?: Disposer): void {
  let local: [parent: unknown, value: unknown] | undefined
  // What the parent read to make its value, while that is made anew at each read.
  let made: Tracker | undefined
  let hooked = false
  function drop(): void {
    made?.stop()
    made = local = undefined
  }
  function valueFor(parent: unknown) {
    if (local) {
      if (made || is(parent, local[0])) return local[1]
      local = undefined
    }
    return parent
  }

  define(props, key, {
    enumerable: true,
    configurable: true,
    get() {
      trackRead(props, key)
      return valueFor(read())
    },
    set(value: unknown) {
      const parent = read()
      const old = valueFor(parent)
      if (is(value, old)) return
      drop()
      local = [parent, value]
      if (parent && typeof parent === 'object') {
        const follow = new Tracker()
        follow.now = drop
        follow.direct = true
        if (follow.read(read) === parent) follow.stop()
        else {
          made = follow
          // The component goes: nothing of the parent is followed for it.
          if (!hooked) {
            hooked = true
            disposer?.add(drop)
          }
        }
      }
      const k = keptOf(props)
      if (k) tell(k, key, { obj: props, key, old, value })
    },
  })
}
