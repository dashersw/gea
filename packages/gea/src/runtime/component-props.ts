import { GEA_SET_PROPS } from './internal-symbols'
import { trackRead } from './with-tracking'

// Function and proxy-free class components have no store to notify on local writes.
// Keep the subscription off the public props object (even "observe" is a valid prop).
function localSignal() {
  let listeners: Set<() => void> | undefined
  return {
    observe(_key: string, run: () => void) {
      const active = (listeners ??= new Set())
      active.add(run)
      return () => active.delete(run)
    },
    notify() {
      if (listeners) for (const run of [...listeners]) run()
    },
  }
}

// A DOM child must keep its identity. Text children still follow the parent.
function memoizeNode(read: () => unknown) {
  let node: Node | undefined
  return () => {
    if (node) return node
    const value = read()
    if (value && typeof value === 'object' && typeof (value as Node).nodeType === 'number') node = value as Node
    return value
  }
}

type Writer = (props: object, key: string, read: () => unknown) => void

// The compiler installs this on the class, leaving read-only components free of
// the local-write runtime. The instance method still receives the parent thunks.
export function classWriter(owner: object): Writer | undefined {
  return (owner.constructor as { [GEA_SET_PROPS]?: Writer })[GEA_SET_PROPS]
}

export function createComponentProps<P>(thunks: { [K in keyof P]: () => P[K] }, writer?: Writer): P {
  const props: Record<string, unknown> = {}
  for (const key in thunks) {
    const thunk = thunks[key]
    if (typeof thunk !== 'function') {
      props[key] = thunk
      continue
    }
    const read = key === 'children' ? memoizeNode(thunk) : thunk
    if (writer) writer(props, key, read)
    else defineReadOnly(props, key, read)
  }
  return props as P
}

export function defineReadOnly(props: object, key: string, get: () => unknown): void {
  Object.defineProperty(props, key, { enumerable: true, configurable: true, get })
}

export function propWriter(...keys: string[]): Writer {
  return (props, key, read) => {
    if (keys.length && !keys.includes(key)) defineReadOnly(props, key, read)
    else defineComponentProp(props, key, read)
  }
}

export function localWriter(...keys: string[]): Writer {
  return (props, key, read) => {
    if (keys.length && !keys.includes(key)) defineReadOnly(props, key, read)
    else defineComponentProp(props, key, read, localSignal())
  }
}

// Function components may be called through mount or an imported direct
// factory. Both pass an object with configurable getters.
export function writeProp(props: object, key: string): void {
  const read = Object.getOwnPropertyDescriptor(props, key)?.get
  if (read) defineComponentProp(props, key, read, localSignal())
}

export function writeProps(props: object, ...keys: string[]): void {
  for (const key of keys.length ? keys : Object.keys(props)) writeProp(props, key)
}

/**
 * A child can replace a supplied value without writing through to its parent.
 * Keep reading the parent while shadowed so tracked bindings stay subscribed.
 * Only allocate local state for a prop the child actually writes.
 */
function defineComponentProp(
  props: object,
  key: string,
  read: () => unknown,
  signal?: ReturnType<typeof localSignal>,
): void {
  let local: [parent: unknown, value: unknown] | undefined
  function valueFor(parent: unknown) {
    if (local) {
      if (Object.is(parent, local[0])) return local[1]
      local = undefined
    }
    return parent
  }

  Object.defineProperty(props, key, {
    enumerable: true,
    configurable: true,
    get() {
      if (signal) trackRead(signal, key)
      return valueFor(read())
    },
    set(value: unknown) {
      const parent = read()
      if (signal && Object.is(value, valueFor(parent))) return
      local = [parent, value]
      signal?.notify()
    },
  })
}
