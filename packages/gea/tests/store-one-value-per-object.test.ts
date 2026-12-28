import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { Store } from '../src/store'
import { CompiledLeanStore, leanGone } from '../src/runtime/compiled-lean-store'
import { CompiledStore } from '../src/runtime/compiled-store'
import { GEA_PROXY_RAW } from '../src/runtime/symbols'

// An object has one value in the stores, whichever field or store it is read
// from. A handler passed to `observe` is told of a change anywhere below its
// field, whichever field or store the change was made through, whether
// anything read the object there or not.

const KINDS = ['Store', 'CompiledStore', 'CompiledLeanStore'] as const
type Kind = (typeof KINDS)[number]

function make(kind: Kind, state: Record<string, unknown>): any {
  if (kind === 'Store') return new Store(state)
  return Object.assign(new (kind === 'CompiledStore' ? CompiledStore : CompiledLeanStore)(), state)
}

async function flush() {
  await new Promise((resolve) => setTimeout(resolve, 0))
}

/** The records a handler of the application received for a field since the last look. */
function hear(store: any, path: string) {
  let records: any[] = []
  let calls = 0
  store.observe(path, (_value: unknown, changes: any[]) => {
    calls++
    records.push(...changes)
  })
  return {
    async take(): Promise<{ calls: number; records: any[] }> {
      await flush()
      const heard = { calls, records }
      calls = 0
      records = []
      return heard
    },
  }
}

function data() {
  const owner = { name: 'o' }
  const rows = [
    { id: 1, name: 'a', owner },
    { id: 2, name: 'b', owner: { name: 'p' } },
  ]
  return { owner, rows }
}

for (const kind of KINDS) {
  describe(`one value for an object in a ${kind}`, () => {
    it('a row is the same value in the list and in a second field', () => {
      const store = make(kind, { items: data().rows, picked: null })
      store.picked = store.items[0]

      assert.equal(store.picked, store.items[0])
      assert.equal(store.items.indexOf(store.picked), 0)
      assert.equal(store.items.lastIndexOf(store.picked), 0)
      assert.ok(store.items.includes(store.picked))
      assert.equal(
        store.items.find((row: any) => row.id === 1),
        store.picked,
      )
      assert.equal(store.items.filter(() => true)[0], store.picked)
      assert.equal([...store.items][0], store.picked)
    })

    it('a row taken out by the value in a second field is the row that goes', async () => {
      const store = make(kind, { items: data().rows, picked: null })
      store.picked = store.items[0]
      store.items.splice(store.items.indexOf(store.picked), 1)
      await flush()

      assert.deepEqual(
        store.items.map((row: any) => row.id),
        [2],
      )
    })

    it('a search finds the object the application made as well as the value of the store', () => {
      const { rows } = data()
      const store = make(kind, { items: rows })

      assert.equal(store.items.indexOf(rows[1]), 1)
      assert.equal(store.items.lastIndexOf(rows[1]), 1)
      assert.ok(store.items.includes(rows[1]))
      assert.equal(store.items.indexOf({ id: 1 }), -1)
      assert.equal(store.items.indexOf(store.items[1], 2), -1)
      assert.equal(store.items.lastIndexOf(store.items[0], -2), 0)
    })

    it('an array made from the rows holds the same values', () => {
      const store = make(kind, { items: data().rows, picked: null, other: null })
      store.picked = store.items[0]
      store.other = store.items.filter((row: any) => row.id === 1)

      assert.equal(store.other[0], store.items[0])
      assert.equal(store.other[0], store.picked)

      store.items = store.items.filter(() => true)
      assert.equal(store.items[0], store.picked)
    })

    it('an object below a row is the same value in a field of its own', () => {
      const { rows, owner } = data()
      const store = make(kind, { items: rows, featured: owner })

      assert.equal(store.items[0].owner, store.featured)
    })

    it('an array is the same value in two fields', () => {
      const { rows } = data()
      const store = make(kind, { items: rows, again: rows })

      assert.equal(store.items, store.again)
      assert.equal(store.items[GEA_PROXY_RAW], rows)
    })

    for (const second of KINDS) {
      it(`a row is the same value in a ${second} that holds it too`, () => {
        const store = make(kind, { items: data().rows })
        const other = make(second, { current: null })
        other.current = store.items[0]

        assert.equal(other.current, store.items[0])
        assert.equal(store.items.indexOf(other.current), 0)
      })
    }

    it('a value read through a getter is the value of the field it comes from', () => {
      const Base = kind === 'Store' ? Store : kind === 'CompiledStore' ? CompiledStore : CompiledLeanStore
      class WithGetters extends (Base as any) {
        get all() {
          return (this as any).items
        }
        get first() {
          return (this as any).items[0]
        }
        get named() {
          return (this as any).items.filter((row: any) => row.name)
        }
      }
      const store: any = new (WithGetters as any)()
      store.items = data().rows

      assert.equal(store.all, store.items)
      assert.equal(store.all[1], store.items[1])
      assert.equal(store.first, store.items[0])
      assert.equal(store.named[1], store.items[1])
      assert.equal(store.items.indexOf(store.named[1]), 1)
    })
  })

  describe(`every holder hears of a change in a ${kind}`, () => {
    it('a row given to a second field as the object itself', async () => {
      const { rows } = data()
      const store = make(kind, { items: rows, picked: null })
      const items = hear(store, 'items')
      const picked = hear(store, 'picked')
      store.picked = rows[0]
      await items.take()
      await picked.take()

      store.picked.name = 'x'
      assert.equal((await items.take()).calls, 1)
      assert.equal((await picked.take()).calls, 1)

      store.items[0].name = 'y'
      assert.equal((await picked.take()).calls, 1)
      assert.equal((await items.take()).calls, 1)
    })

    it('an object that sits below a row and in a field of its own, read through neither', async () => {
      const { rows, owner } = data()
      const store = make(kind, { items: rows, featured: owner })
      const items = hear(store, 'items')
      const featured = hear(store, 'featured')

      store.featured.name = 'x'
      assert.equal((await items.take()).calls, 1)
      assert.equal((await featured.take()).calls, 1)

      store.items[0].owner.name = 'y'
      assert.equal((await featured.take()).calls, 1)
      assert.equal((await items.take()).calls, 1)

      // The other row has an owner of its own.
      store.items[1].owner.name = 'z'
      assert.equal((await featured.take()).calls, 0)
      assert.equal((await items.take()).calls, 1)
    })

    it('a row that is also kept by its key in an object', async () => {
      const { rows } = data()
      const store = make(kind, { items: rows, byId: { 1: rows[0], 2: rows[1] } })
      const items = hear(store, 'items')
      const byId = hear(store, 'byId')

      store.byId[1].name = 'x'
      assert.equal((await items.take()).calls, 1)
      assert.equal((await byId.take()).calls, 1)

      store.items[1].name = 'y'
      assert.equal((await byId.take()).calls, 1)
      assert.equal((await items.take()).calls, 1)
    })

    for (const second of KINDS) {
      it(`a row that a ${second} holds too`, async () => {
        const { rows } = data()
        const store = make(kind, { items: rows })
        const other = make(second, { current: rows[0] })
        const items = hear(store, 'items')
        const current = hear(other, 'current')

        other.current.name = 'x'
        assert.equal((await items.take()).calls, 1)
        assert.equal((await current.take()).calls, 1)

        store.items[0].name = 'y'
        assert.equal((await current.take()).calls, 1)
        assert.equal((await items.take()).calls, 1)

        store.items[1].name = 'z'
        assert.equal((await current.take()).calls, 0)
      })
    }

    it('a row that was pushed and then given to a second field', async () => {
      const store = make(kind, { items: [], picked: null })
      const row = { id: 9, name: 'n' }
      store.items.push(row)
      store.picked = row
      const items = hear(store, 'items')
      await items.take()

      store.picked.name = 'x'
      assert.equal((await items.take()).calls, 1)
    })

    it('an object three levels down that a field of its own holds too', async () => {
      const leaf = { v: 1 }
      const store = make(kind, { tree: { a: { b: [{ leaf }] } }, leaf })
      const tree = hear(store, 'tree')

      store.leaf.v = 2
      assert.equal((await tree.take()).calls, 1)
    })

    it('a store that was disposed of holds nothing, until something listens to it again', async () => {
      const { rows } = data()
      const store = make(kind, { items: rows })
      // What a component is when it keeps a row in its state.
      const view = make(kind, { editing: null, byKey: new Map() })
      view.editing = store.items[0]
      view.byKey.set('first', rows[1])
      const before = hear(view, 'editing')
      void view.byKey.get('first').name
      const keys = hear(view, 'byKey')
      store.items[0].name = 'x'
      store.items[1].name = 'x'
      assert.equal((await before.take()).calls, 1)
      assert.equal((await keys.take()).calls, 1, 'the row in the Map of the field is followed too')

      leanGone(view)
      store.items[0].name = 'y'
      store.items[1].name = 'z'
      assert.equal((await before.take()).calls, 0, 'nothing below the field is followed any more')
      assert.equal((await keys.take()).calls, 0)

      const again = hear(view, 'editing')
      store.items[0].name = 'w'
      assert.equal((await again.take()).calls, 1)
    })

    it('a field that gave the object up hears no more of it', async () => {
      const { rows } = data()
      const store = make(kind, { items: rows, picked: rows[0], byId: { 1: rows[0] } })
      const picked = hear(store, 'picked')
      const byId = hear(store, 'byId')
      const items = hear(store, 'items')

      store.picked = null
      store.byId[1] = rows[1]
      await picked.take()
      await byId.take()
      await items.take()

      store.items[0].name = 'x'
      assert.equal((await picked.take()).calls, 0)
      assert.equal((await byId.take()).calls, 0)
      assert.equal((await items.take()).calls, 1)
    })

    it('an array that no longer has the row hears no more of it', async () => {
      const { rows } = data()
      const store = make(kind, { items: rows, picked: rows[0] })
      const items = hear(store, 'items')
      store.items.splice(0, 1)
      await items.take()

      store.picked.name = 'x'
      assert.equal((await items.take()).calls, 0)

      store.items.push(store.picked)
      await items.take()
      store.picked.name = 'y'
      assert.equal((await items.take()).calls, 1)
    })

    it('a row replaced at its index is no row of the array any more', async () => {
      const { rows } = data()
      const store = make(kind, { items: rows, picked: rows[0] })
      const items = hear(store, 'items')
      store.items[0] = { id: 3, name: 'c' }
      await items.take()

      store.picked.name = 'x'
      assert.equal((await items.take()).calls, 0)
    })

    it('an array in two fields is told to both with what happened to it', async () => {
      const { rows } = data()
      const store = make(kind, { items: rows, again: rows })
      const items = hear(store, 'items')
      const again = hear(store, 'again')

      store.items.push({ id: 3, name: 'c' })
      const first = await items.take()
      const second = await again.take()
      assert.equal(first.calls, 1)
      assert.equal(second.calls, 1)
      assert.equal(first.records[0].type, 'append')
      assert.equal(second.records[0].type, 'append')
      assert.equal(store.again.length, 3)
    })

    it('a Date, a Map and a Set are told from the moment a field holds them', async () => {
      const when = new Date(0)
      const byId = new Map<number, unknown>()
      const tags = new Set<string>()
      const store = make(kind, { when: null, byId: null, tags: null, row: { when: null as Date | null } })
      const heard = {
        when: hear(store, 'when'),
        byId: hear(store, 'byId'),
        tags: hear(store, 'tags'),
        row: hear(store, 'row'),
      }
      store.when = when
      store.byId = byId
      store.tags = tags
      store.row.when = when
      for (const field of Object.values(heard)) await field.take()

      // Changed through what the application kept, read through no store.
      when.setFullYear(2001)
      byId.set(1, 'a')
      tags.add('t')
      assert.equal((await heard.when.take()).calls, 1)
      assert.equal((await heard.byId.take()).calls, 1)
      assert.equal((await heard.tags.take()).calls, 1)
      assert.equal((await heard.row.take()).calls, 1)
    })

    it('a member of a Map is the value of the store and is told to the rows that hold it', async () => {
      const { rows } = data()
      const store = make(kind, { items: rows, byId: new Map([[1, rows[0]]]) })
      const items = hear(store, 'items')
      const byId = hear(store, 'byId')

      assert.equal(store.byId.get(1), store.items[0])

      store.byId.get(1).name = 'x'
      assert.equal((await items.take()).calls, 1)
      assert.equal((await byId.take()).calls, 1)

      store.items[0].name = 'y'
      assert.equal((await byId.take()).calls, 1)
    })
  })
}
