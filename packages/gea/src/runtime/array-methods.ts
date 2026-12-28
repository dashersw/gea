import { ALL, keptOf, type Kept } from './kept'
import { links } from './links'
import { behind, isArray, same } from './store-helpers'

// See `page`: the compiler puts the answer in place of the name, so it is named where it is asked.
declare const __GEA_WRITES__: unknown
declare const __GEA_ARRAY_CHANGES__: unknown

type Method = (this: unknown, ...args: unknown[]) => unknown

// The methods of an array that put rows in, take rows out, put them in
// another order or search them, as the value the stores hand out for an
// array gives them.
//
// Each is told as one change, with what it did, so that a list can show a
// push as rows that came and a splice as rows that went. Without this part
// the same methods run on the value like any other method of an array, as
// reads and writes of its places, and every write is told on its own.
//
// A build carries this part where a module of it, or one of its
// dependencies, names one of these methods. The part reaches the rest of
// the store runtime through `links`, so a build that names a method and has
// no value of the stores carries the part alone.

const natives = Array.prototype as unknown as Record<string, Method>

// A method that puts rows in, takes rows out or puts them in another order
// runs on the array itself, and is told as one change. One that leaves the
// array as it was is no change: a pop of what is empty, a splice that takes
// nothing out and puts nothing in.
function mutate(obj: unknown[], k: Kept | undefined, name: string, args: unknown[]): unknown {
  const before = obj.length
  // An order that is the one the array had is no change either.
  const was = k && /^(sort|reverse)$/.test(name) && obj.slice()
  // The array keeps the objects themselves. The argument count stays as it
  // is: `splice(start)` and `splice(start, undefined)` differ.
  for (let i = name === 'splice' ? 2 : 0; i < args.length; i++) args[i] = links.taken!(args[i])
  const by = was && (args[0] as ((a: unknown, b: unknown) => number) | undefined)
  // What a sort compares is what a read hands out: the reads of it are followed.
  if (by) args[0] = (a: unknown, b: unknown) => by(links.out!(a), links.out!(b))
  const result = natives[name].apply(obj, args)
  if (
    k &&
    (was
      ? was.some((value, i) => !same(value, obj[i]))
      : obj.length !== before || (name === 'splice' && (result as unknown[]).length))
  ) {
    links.tell!(
      k,
      ALL,
      // What the method did, for whoever is called at the write itself: see `slots`.
      typeof __GEA_WRITES__ === 'undefined' || !!__GEA_WRITES__
        ? { obj, method: name, before, after: obj.length, args, result }
        : undefined!,
    )
  }
  return result
}

/**
 * Run the method `name` of arrays, one that changes the array, on `list`
 * as its value in the stores would: whoever reads the array is told. No
 * such value is made for it.
 */
export function storeCall(list: object, name: string, args: unknown[]): unknown {
  const obj = behind(list) as unknown[]
  return mutate(obj, keptOf(obj), name, args)
}

/** The value of an array gives these methods from now on. */
export function linkMethods(): void {
  links.method ??= (k, name, val) => {
    // A build where no module names a method that changes an array, the
    // application's own or a dependency's, has nothing that calls one. What
    // is called from outside the build runs on the array like any other of
    // its methods: the change is then made of writes to its places, as it
    // is without this part.
    const changes =
      (typeof __GEA_ARRAY_CHANGES__ === 'undefined' || !!__GEA_ARRAY_CHANGES__) &&
      /^(push|pop|shift|unshift|splice|sort|reverse)$/.test(name)
    if (val !== natives[name] || !(changes || /^(indexOf|lastIndexOf|includes)$/.test(name))) return val
    // `this` is whoever the call was made on. A method that is called on
    // nothing, `const { push } = store.items; push(row)`, runs on the array it
    // was read from.
    return function (this: unknown, ...args: unknown[]): unknown {
      const self = this ?? k.proxy
      const obj = behind(self)
      if (!isArray(obj)) return val.apply(self, args)
      if (changes) {
        const result = mutate(obj, keptOf(obj), name, args)
        // What comes out of the array is handed out as a read would hand it out.
        return name === 'splice' ? (result as unknown[]).map(links.out!) : links.out!(result)
      }
      // The array has the objects themselves. A search for the value a store
      // hands out for one of them, or for the object the application made,
      // finds it there.
      const wanted = (args[0] = behind(args[0]))
      const found = val.apply(obj, args)
      // An array that came inside an object the application made can have
      // the values a store hands out, where the store has the objects.
      return (found === -1 || found === false) && wanted && typeof wanted === 'object'
        ? val.apply(obj.map(behind), args)
        : found
    }
  }
}
