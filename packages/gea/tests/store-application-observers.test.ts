import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { isDeepStrictEqual } from 'node:util'
import { Store, type Change } from '../src/store'
import { CompiledLeanStore } from '../src/runtime/compiled-lean-store'
import { CompiledStore } from '../src/runtime/compiled-store'
import { GEA_ROW_LIST } from '../src/runtime/internal-symbols'
import { subscribeRows } from '../src/runtime/list-notes'

// A handler passed to `observe` receives one record for each change below
// its field, however many handlers, lists and bindings follow the same
// objects. A list is told through the array and the rows it follows, with
// records of its own: it names itself with a third argument.

async function flush() {
  await new Promise((resolve) => setTimeout(resolve, 0))
}

interface Row {
  id: string
  name: string
  done?: boolean
  sub?: { v: number }
}

interface Shape {
  groups: { id: string; name: string; items: Row[] }[]
  items: Row[]
  tags: Set<string>
  byId: Map<string, number>
  due: Date
  rows: { id: number; when: Date; seen: Set<string> }[]
  observe(
    path: string | readonly string[],
    handler: (value: any, changes: Change[]) => void,
    internal?: symbol,
  ): () => void
}

function fields() {
  return {
    groups: [
      { id: 'g1', name: 'G1', items: [{ id: 'a', name: 'a', sub: { v: 1 } }] },
      { id: 'g2', name: 'G2', items: [] as Row[] },
    ],
    items: [
      { id: 'x', name: 'x', done: false },
      { id: 'y', name: 'y', done: true },
    ],
    tags: new Set(['t']),
    byId: new Map([['a', 1]]),
    due: new Date(2026, 0, 1),
    rows: [{ id: 1, when: new Date(2026, 0, 2), seen: new Set<string>() }],
  }
}

const kinds: Record<string, () => Shape> = {
  Store: () => {
    class S extends Store {
      groups = fields().groups
      items = fields().items
      tags = fields().tags
      byId = fields().byId
      due = fields().due
      rows = fields().rows
    }
    return new S() as unknown as Shape
  },
  CompiledStore: () => {
    class S extends CompiledStore {
      groups = fields().groups
      items = fields().items
      tags = fields().tags
      byId = fields().byId
      due = fields().due
      rows = fields().rows
    }
    return new S() as unknown as Shape
  },
  CompiledLeanStore: () => {
    class S extends CompiledLeanStore {
      groups = fields().groups
      items = fields().items
      tags = fields().tags
      byId = fields().byId
      due = fields().due
      rows = fields().rows
    }
    return new S() as unknown as Shape
  },
}

function record(store: Shape, path: string, internal?: symbol): Change[][] {
  const calls: Change[][] = []
  // A list follows the array at the path, whatever object has it.
  if (internal) subscribeRows(store, [path], (_value, changes) => calls.push(changes ?? []))
  else store.observe(path, (_value, changes) => calls.push(changes))
  return calls
}

for (const [kind, make] of Object.entries(kinds)) {
  describe(`what an application's observe handler receives from ${kind}`, () => {
    it('one record for a write below a row of a list', async () => {
      const store = make()
      const own = record(store, 'groups')
      const list = record(store, 'groups', GEA_ROW_LIST)
      const other = record(store, 'groups')

      store.groups[0].items[0].name = 'changed'
      await flush()

      for (const calls of [own, other]) {
        assert.equal(calls.length, 1)
        assert.equal(calls[0].length, 1)
        assert.equal(calls[0][0].previousValue, 'a')
        assert.equal(calls[0][0].newValue, 'changed')
        assert.equal(calls[0][0].above, undefined)
      }
      // The write was to no key of a row of the list: whoever shows the name follows the item itself.
      assert.equal(list.length, 0)
    })

    it('the same records for a deeper write, a push and a removal below a row', async () => {
      const store = make()
      const own = record(store, 'groups')
      record(store, 'groups', GEA_ROW_LIST)
      record(store, '')

      store.groups[0].items[0].sub!.v = 2
      await flush()
      store.groups[0].items.push({ id: 'b', name: 'b' })
      await flush()
      store.groups[0].items.splice(0, 1)
      await flush()

      assert.equal(own.length, 3)
      for (const changes of own) assert.equal(changes.filter((change) => change.above).length, 0)
      assert.equal(own[0].length, 1)
      assert.equal(own[0][0].previousValue, 1)
      assert.equal(own[0][0].newValue, 2)
    })

    it('the same records whatever else observes the field', async () => {
      const alone = make()
      const first = record(alone, 'items')
      const shared = make()
      const second = record(shared, 'items')
      record(shared, 'items')
      const list = record(shared, 'items', GEA_ROW_LIST)
      const whole = record(shared, '')

      for (const store of [alone, shared]) {
        store.items[0].name = 'x1'
        store.items[1].name = 'y1'
        store.items[0].done = true
        store.items[0].name = 'x2'
      }
      await flush()

      const plain = (calls: Change[][]) =>
        calls.map((changes) =>
          changes.map(({ type, previousValue, newValue, field }) => ({ type, previousValue, newValue, field })),
        )
      assert.deepEqual(plain(second), plain(first))
      assert.deepEqual(plain(whole), plain(first))
      // The list gets a record for each write, naming the row and the key.
      assert.deepEqual(
        list[0].map(({ row, field }) => [(row as Row).id, field]),
        [
          ['x', 'name'],
          ['y', 'name'],
          ['x', 'done'],
          ['x', 'name'],
        ],
      )
    })

    it('a handler hears of what is written after it was passed, whatever observed the store before', async () => {
      const store = make()
      const first = record(store, 'items')
      const whole = record(store, '')
      store.items[0].name = 'one'
      store.tags.add('before')
      const late = record(store, 'items')
      const lateWhole = record(store, '')
      const never = record(store, 'tags')
      store.items[1].name = 'two'
      await flush()

      assert.equal(first.length, 1)
      assert.equal(whole.length, 1)
      assert.equal(first[0][0].newValue, 'one')
      // The later ones hear of the second write, and of nothing made before they came.
      assert.equal(late.length, 1)
      assert.equal(late[0].length, 1)
      assert.equal(lateWhole.length, 1)
      assert.deepEqual(
        lateWhole[0].map((change) => change.prop),
        ['items'],
      )
      assert.equal(never.length, 0)
      // Every one of them hears of the next write.
      store.tags.add('after')
      store.items[0].name = 'three'
      await flush()
      assert.equal(first.length, 2)
      assert.equal(late.length, 2)
      assert.equal(never.length, 1)
      assert.equal(whole[1].length, lateWhole[1].length)
    })

    it('a handler that comes for a second field still hears of what was written to the first', async () => {
      const store = make()
      const calls: string[] = []
      const handler = (_value: unknown, changes: Change[]) => calls.push(changes.map((change) => change.prop).join())
      store.observe('items', handler)
      store.items[0].name = 'one'
      // The same handler comes for another field while that write waits to be told.
      store.observe('tags', handler)
      await flush()
      assert.deepEqual(calls, ['items'])

      store.tags.add('later')
      await flush()
      assert.deepEqual(calls, ['items', 'tags'])
    })

    it('a handler that came late hears of a later write and of what follows it', async () => {
      const store = make()
      record(store, 'items')
      store.items[0].name = 'one'
      const late = record(store, 'items')
      // The plain store notes this in the record of the write before it.
      store.items[1].name = 'two'
      store.items.push({ id: 'z', name: 'z' })
      await flush()

      assert.equal(late.length, 1)
      assert.equal(late[0].length, 2)
    })

    it('a deleted field as one record that names no row', async () => {
      const store = make()
      const own = record(store, 'groups')
      const list = record(store.groups[0] as unknown as Shape, 'items', GEA_ROW_LIST)

      delete store.groups[0].items[0].sub
      await flush()

      assert.equal(own.length, 1)
      assert.equal(own[0].length, 1)
      assert.deepEqual(own[0][0].previousValue, { v: 1 })
      assert.equal(own[0][0].row, undefined)
      assert.equal(own[0][0].above, undefined)
      // The list that shows the row learns which row was written to, and under which key.
      assert.deepEqual(
        list[0].map(({ row, field }) => [(row as Row).id, field]),
        [['a', 'sub']],
      )
    })

    it('keeps a handler once however often it is passed', async () => {
      const store = make()
      let calls = 0
      const handler = () => calls++
      store.observe('items', handler)
      const off = store.observe('items', handler)

      store.items[0].name = 'again'
      await flush()
      assert.equal(calls, 1)

      off()
      store.items[0].name = 'gone'
      await flush()
      assert.equal(calls, 1)
    })
  })

  describe(`a Map, a Set and a Date read through ${kind}`, () => {
    it('keep their prototype and show no property of their own', () => {
      const store = make()
      const values: [object, object][] = [
        [store.tags, Set.prototype],
        [store.byId, Map.prototype],
        [store.due, Date.prototype],
        [store.rows[0].when, Date.prototype],
        [store.rows[0].seen, Set.prototype],
      ]
      for (const [value, prototype] of values) {
        assert.equal(Object.getPrototypeOf(value), prototype)
        assert.deepEqual(Object.keys(value), [])
        assert.equal(JSON.stringify({ ...value }), '{}')
      }
      assert.equal(isDeepStrictEqual(store.tags, new Set(['t'])), true)
      assert.equal(isDeepStrictEqual(store.byId, new Map([['a', 1]])), true)
      assert.equal(isDeepStrictEqual(store.due, new Date(2026, 0, 1)), true)
      assert.deepEqual([...structuredClone(store.byId)], [['a', 1]])
      assert.equal(structuredClone(store.due).getTime(), new Date(2026, 0, 1).getTime())
      assert.equal(new Date(store.due).getTime(), store.due.getTime())
    })

    it('report a change made in place, once', async () => {
      const store = make()
      const tags = record(store, 'tags')
      const byId = record(store, 'byId')
      const due = record(store, 'due')
      const rows = record(store, 'rows')
      void [store.tags, store.byId, store.due, store.rows[0].when, store.rows[0].seen]

      store.tags.add('u')
      store.tags.add('u')
      store.byId.set('a', 1)
      store.byId.set('a', 2)
      store.due.setFullYear(2030)
      store.rows[0].when.setDate(9)
      store.rows[0].seen.add('me')
      await flush()

      assert.equal(tags.length, 1)
      assert.equal(byId.length, 1)
      assert.equal(due.length, 1)
      assert.equal(rows.length, 1)
      assert.equal(store.tags.has('u'), true)
      assert.equal(store.byId.get('a'), 2)
      assert.equal(store.due.getFullYear(), 2030)

      store.tags.delete('missing')
      store.byId.delete('missing')
      store.due.setFullYear(2030)
      await flush()
      assert.equal(tags.length + byId.length + due.length, 3)
    })

    it('leave the methods of a subclass and of the object itself in charge', async () => {
      const calls: string[] = []
      class Counted extends Map<string, number> {
        set(key: string, value: number): this {
          calls.push('subclass')
          return super.set(key, value)
        }
      }
      const own = new Set<string>()
      Object.defineProperty(own, 'add', {
        value(this: Set<string>, value: string) {
          calls.push('own')
          return Set.prototype.add.call(this, value)
        },
        configurable: true,
        writable: true,
      })
      const store = make()
      store.byId = new Counted()
      store.tags = own
      await flush()
      const byId = record(store, 'byId')

      store.byId.set('k', 1)
      store.tags.add('v')
      await flush()

      assert.deepEqual(calls, ['subclass', 'own'])
      assert.equal(Object.getPrototypeOf(store.byId), Counted.prototype)
      assert.equal(byId.length, 1)
      assert.equal(store.tags.has('v'), true)
    })
  })
}
