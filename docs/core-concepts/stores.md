# Stores

Stores are the state management layer of Gea. A store holds shared application state, exposes methods to mutate it, and notifies the framework when anything changes — all through a deep `Proxy` that intercepts every property access and mutation.

## Creating a Store

Extend `Store`, declare reactive properties as class fields, add mutation methods, and export a singleton instance.

```ts
import { Store } from '@geajs/core'

class TodoStore extends Store {
  todos: Todo[] = []
  filter: 'all' | 'active' | 'completed' = 'all'
  draft = ''

  add(text?: string) {
    const t = (text ?? this.draft).trim()
    if (!t) return
    this.draft = ''
    this.todos.push({ id: uid(), text: t, done: false })
  }

  toggle(id: string) {
    const todo = this.todos.find(t => t.id === id)
    if (todo) todo.done = !todo.done
  }

  remove(id: string) {
    this.todos = this.todos.filter(t => t.id !== id)
  }

  setFilter(filter: 'all' | 'active' | 'completed') {
    this.filter = filter
  }
}

export default new TodoStore()
```

Always export a **singleton instance** (`export default new MyStore()`), not the class.

## Reactivity

The store instance is wrapped in a deep `Proxy`. Any mutation — direct assignment, nested property change, or array method call — is automatically tracked.

```ts
// All of these trigger reactive updates:
this.count++
this.user.name = 'Alice'
this.todos.push({ id: '1', text: 'New', done: false })
this.items.splice(2, 1)
this.items.sort((a, b) => a.order - b.order)
this.todos = this.todos.filter(t => !t.done)
```

Changes are batched via `queueMicrotask` — multiple synchronous mutations in the same method produce a single notification cycle. This means you can update several properties in one method and the DOM will be patched only once.

A write that changes nothing updates nothing: the same value over itself, `NaN` over `NaN`, a `sort` of what is in order, a `pop` of an empty array, a `delete` of a key that is not there.

A `Map` or a `Set` in a store is tracked as well, and so are the objects kept in it: `this.byId.get(id).name = 'Alice'` updates what reads that name. A member or a key that is an object is found by the value the store hands out for it and by the object you created, and comes out of the `Map` or `Set` as the value the store has for it. A `Map`, `Set` or `Date` that is frozen is tracked like one that is not: `Object.freeze` does not stop `set`, `add` or `setTime`, and what read it updates.

The keys of an object are tracked like its values: `Object.keys(this.byName)`, `'x' in this.byName` and `{ ...this.byName }` update what read them when a key comes or goes. This holds for the store itself too.

A frozen object is read through the store like any other. A write to it throws, as it does without a store, and an object inside it that is not frozen can still be written. Frozen rows in a list are replaced, added, moved and removed like ordinary ones. An object in a store can be frozen through the store, `Object.freeze(this.config)`, or through the object you created: either way it stays tracked, and so does what is inside it. `Object.isFrozen()` and `Object.isSealed()` say of a store value what they say of the object. After an object was frozen behind the store, read it from the store again: a value you kept from before is the one for the object as it was. A single key made read-only with `Object.defineProperty` is read like any other, and `Object.getOwnPropertyDescriptor()` gives what a read of the key gives.

A place in the page that writes to something it reads, such as `{store.renders++}` or a getter that sorts the array it returns in place, is run again by its own write until it writes nothing new. One that never comes to rest is stopped after 100 runs in one update, and the error is reported.

A function is a value too: assigning one to a field updates what reads the field, an event handler included.

`Map`, `Set` and `Date` support, frozen objects, `observe()` and `silent()` are parts of the runtime that a build includes only when a module of the application uses them. If only code that the Vite plugin does not compile needs one, the page throws an error that names it and the option that adds it: see [Vite Plugin](../tooling/vite-plugin.md#options).

## One Value for One Object

A store hands out one value for an object or an array, wherever you read it: in a field, in a second field that holds it too, from a getter, in a list row, in the props of a child component, in another store.

```ts
store.picked = store.items[1]

store.picked === store.items[1]      // true
store.items.indexOf(store.picked)    // 1
otherStore.editing = store.picked    // the same value in the other store
```

So a row can be compared with another, and found in its array by the value a handler or a child component was given.

A change belongs to the object, not to the way that led to it. A place in the page that read `name` of a row is updated when `name` of that row is written, whichever field, getter, child component or store the row was read through, and whichever one it was written through. After `this.visible = this.items`, `this.picked = this.items[1]` or `otherStore.editing = this.items[1]`, a write through any of them updates what reads the others.

The same holds for what a getter reads. A getter is code: what is shown from it is updated when something it read while it ran is written, however deep that was and whatever it returned.

The value is a stand-in for the object, not the object: for a `row` you created and pushed, `store.items[0] !== row`, though both lead to the same data. Write through the store. A write made to your own object directly is not seen.

## Array Methods

These array methods on store properties are intercepted to produce fine-grained change events:

| Method | Change type |
| --- | --- |
| `push(...items)` | `append`, with `start` and `count` |
| `pop()` | `remove` of the last row |
| `shift()` | `remove` of the first row |
| `splice(start, deleteCount)` | `remove`, with `start` and `count` |
| `splice(start, deleteCount, ...items)` | `reorder` |
| `unshift(...items)` | `reorder` |
| `sort(compareFn?)` | `reorder` |
| `reverse()` | `reorder` |

Replacing an array with a superset (same prefix + new items) is automatically detected as an efficient `append` operation.

The function you pass to `sort` is given the values the store has for two rows, like the callbacks of the reading methods.

The reading methods (`map`, `filter`, `find`, `findIndex`, `forEach`, `some`, `every`, `reduce`) hand each row to your callback as the value the store has for it. `indexOf`, `lastIndexOf` and `includes` find a row by that value, and by the object you put into the store.

## StoreChange

Each mutation produces a `StoreChange` object describing what happened:

```ts
interface StoreChange {
  prop: string           // the field of the store that changed
  pathParts?: string[]
  type?: 'update' | 'append' | 'remove' | 'add' | 'delete' | 'reorder'
  start?: number         // for append and remove: the first row
  count?: number         // for append and remove: how many rows
  aipu?: boolean         // a row of the array was replaced in place
  arix?: number          // the index of that row
  previousValue?: any
  newValue?: any
  target?: any
}
```

## observe(path, handler)

Low-level observation API. The Vite plugin generates these calls automatically, but you can use them manually when needed.

```ts
const store = new CounterStore()

// Observe all changes
const unsubscribe = store.observe([], (value, changes) => {
  console.log('Store changed:', changes)
})

// Observe a specific path
store.observe('todos', (value, changes) => {
  console.log('Todos array changed:', value)
})

// Observe a nested path
store.observe('user.profile.name', (value, changes) => {
  console.log('User name changed to:', value)
})

// Stop observing
unsubscribe()
```

**Parameters:**

| Param | Type | Description |
| --- | --- | --- |
| `path` | `string \| string[]` | Dot-separated path or array of path parts. Empty string/array observes all changes. |
| `handler` | `(value, changes) => void` | Called with the current value at the path and the batch of changes. |

**Returns:** `() => void` — call to unsubscribe.

A handler is called in a microtask after the writes, once for all of them, and hears of the writes made after it was passed to `observe`. A handler of a field hears of writes to the objects under the field too. A path that names a getter is called for every change of the store, with what the getter returns now.

The value a handler is called with is the one the store hands out: inside `store.observe('user', (user) => …)`, `user === store.user`. A handler of a nested path is called with `undefined` when the path ends early, as after `store.user = null` for `'user.profile.name'`.

Several writes of one field of a plain `Store` in one turn give one change record: its `previousValue` is what the field had before the first write, its `newValue` what it has after the last.

A build includes `observe` for compiled stores when a module of the application names it. If the only callers are outside the code the Vite plugin compiles, pass `geaPlugin({ runtime: ['observe'] })`: see [Vite Plugin](../tooling/vite-plugin.md#options).

## silent(fn)

Runs a function whose writes to the store do not update the page and call no observer. Records of them are not kept. Writes made after `silent()` returns are ordinary again.

```ts
store.silent(() => {
  store.items.splice(fromIndex, 1)
  store.items.splice(toIndex, 0, draggedItem)
})
```

This is useful for drag-and-drop reordering, bulk imports, or any scenario where you handle the DOM updates yourself and don't want the framework to patch the DOM redundantly.

The store does not lose track of what changed silently. A list goes on following its array: a row that came in silently is shown the next time the list changes, and a later write to that row updates it. A place in the page that read an object or an array that was replaced or changed silently is brought up to date with the next ordinary write to a store. A number or a string written silently stays as the page shows it until that field is written again.

Every store has `silent(fn)`, and `flushSync()`, which brings the page up to date at once, inside an event handler too. Without it the page is up to date by the next microtask at the latest. After a click or another event of the user it can be up to date as soon as the handlers of the event are done, so do not count on reading the old page there.

## Multiple Stores

Split state into domain-specific stores when different concerns are independent:

```
flight-store.ts    → navigation step, boarding pass
options-store.ts   → luggage, seat, meal selections
payment-store.ts   → payment form, completion status
```

Each store is an independent singleton. Stores can import and call each other:

```ts
import { Store } from '@geajs/core'
import optionsStore from './options-store'
import paymentStore from './payment-store'

class FlightStore extends Store {
  step = 1
  boardingPass = null

  startOver() {
    this.step = 1
    this.boardingPass = null
    optionsStore.reset()
    paymentStore.reset()
  }
}

export default new FlightStore()
```

Keep a single store when the state is small and cohesive — like a simple counter or todo list.
