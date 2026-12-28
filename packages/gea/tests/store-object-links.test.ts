import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { Store, type Change } from '../src/store'
import { CompiledLeanStore } from '../src/runtime/compiled-lean-store'
import { CompiledStore } from '../src/runtime/compiled-store'
import { keptOf } from '../src/runtime/kept'
import { rawValue } from '../src/runtime/store-helpers'
import { GEA_ROW_LIST } from '../src/runtime/internal-symbols'
import { subscribeRows } from '../src/runtime/list-notes'
import { GEA_PROXY_RAW } from '../src/runtime/symbols'

// An object can be in several places: two fields of a store, the arrays of
// two rows, two stores. The object does not know who refers to it, and a
// write to one of its keys tells whoever follows the object, wherever they
// reached it from. A handler passed to `observe` follows everything below
// its field. A list follows its array and the rows in it.

async function flush() {
  await new Promise((resolve) => setTimeout(resolve, 0))
}

interface Row {
  id: number
  name: string
  more?: { city: string }
}

interface Group {
  id: string
  members: Row[]
}

interface Shape {
  items: Row[]
  fav: Row[]
  picked: Row | null
  groups: Group[]
  readonly odd: Row[]
  observe(path: string, handler: (value: any, changes: Change[]) => void, internal?: symbol): () => void
}

function fields() {
  return {
    items: [
      { id: 1, name: 'a', more: { city: 'X' } },
      { id: 2, name: 'b', more: { city: 'Y' } },
      { id: 3, name: 'c', more: { city: 'Z' } },
    ] as Row[],
    fav: [] as Row[],
    picked: null as Row | null,
    groups: [
      { id: 'g1', members: [{ id: 10, name: 'm' }] },
      { id: 'g2', members: [] },
    ] as Group[],
  }
}

const kinds: Record<string, () => Shape> = {
  Store: () => {
    class S extends Store {
      items = fields().items
      fav = fields().fav
      picked = fields().picked
      groups = fields().groups
      get odd() {
        return this.items.filter((row) => row.id % 2)
      }
    }
    return new S() as unknown as Shape
  },
  CompiledStore: () => {
    class S extends CompiledStore {
      items = fields().items
      fav = fields().fav
      picked = fields().picked
      groups = fields().groups
      get odd() {
        return this.items.filter((row) => row.id % 2)
      }
    }
    return new S() as unknown as Shape
  },
  CompiledLeanStore: () => {
    class S extends CompiledLeanStore {
      items = fields().items
      fav = fields().fav
      picked = fields().picked
      groups = fields().groups
      get odd() {
        return this.items.filter((row) => row.id % 2)
      }
    }
    return new S() as unknown as Shape
  },
}

/** How often a handler of the application was called for a field since the last look. */
function hear(store: Shape, path: string) {
  let calls = 0
  const off = store.observe(path, () => calls++)
  return {
    off,
    take(): number {
      const heard = calls
      calls = 0
      return heard
    },
  }
}

/** What a list was told since the last look: `id.key` of each record that names a row. */
function told(listen: (handler: (value: unknown, changes?: Change[]) => void) => () => void) {
  let calls: Change[][] = []
  const off = listen((_value, changes) => calls.push(changes ?? []))
  return {
    off,
    get calls() {
      return calls.length
    },
    rows(): string[] {
      const seen = calls.flat().map((c) => `${(c.row as Row | Group | undefined)?.id ?? '-'}.${String(c.field ?? '')}`)
      calls = []
      return seen
    },
  }
}

/** A list over a field of a store, named to `observe` as the runtime names one. */
const list = (store: Shape, path: string, as: symbol = GEA_ROW_LIST) =>
  told((handler) => store.observe(path, handler as (value: any, changes: Change[]) => void, as))

/** A list over an array that an object below a store has. */
const listOf = (owner: object, key: string) => told((handler) => subscribeRows(owner, [key], handler))

for (const [kind, make] of Object.entries(kinds)) {
  describe(`an object in several places of ${kind}`, () => {
    it('a write through one field is heard under the other', async () => {
      const store = make()
      store.picked = store.items[1]
      await flush()
      const items = hear(store, 'items')
      const picked = hear(store, 'picked')

      store.picked!.name = 'B'
      await flush()
      assert.equal(items.take(), 1, 'the list field hears the write made through `picked`')
      assert.equal(picked.take(), 1)

      store.items[1].name = 'C'
      await flush()
      assert.equal(picked.take(), 1, '`picked` hears the write made through the list')
      assert.equal(items.take(), 1)
      assert.equal(rawValue(store).picked!.name, 'C')
    })

    it('a copy that carries every own key of an object is an object of its own', async () => {
      const store = make()
      const raw = rawValue(store.items[0])
      assert.ok(keptOf(raw), 'the row was handed out, so the stores keep a record of it')
      assert.equal(keptOf(store.items[0]), keptOf(raw), 'asked through the value of the store too')
      // What the state proxy of another library does with an object it is given.
      const copy: Record<PropertyKey, unknown> = {}
      for (const key of Reflect.ownKeys(raw)) copy[key] = (raw as unknown as Record<PropertyKey, unknown>)[key]
      assert.equal(keptOf(copy), undefined)

      store.picked = copy as unknown as Row
      await flush()
      const items = hear(store, 'items')
      const picked = hear(store, 'picked')
      store.picked!.name = 'copied'
      await flush()
      assert.equal(picked.take(), 1)
      assert.equal(items.take(), 0, 'the list that has the original hears nothing')
      assert.equal(raw.name, 'a')
      assert.equal(keptOf(copy)?.obj, copy, 'the copy has a record of its own')
      assert.notEqual(store.picked, store.items[0])
    })

    it('a handler that an earlier one took out in the same round is not called', async () => {
      const store = make()
      const heard: string[] = []
      const offs: (() => void)[] = []
      store.observe('picked', () => {
        heard.push('first')
        offs[0]()
      })
      offs.push(store.observe('picked', () => heard.push('second')))
      store.observe('picked', () => heard.push('third'))
      store.picked = { id: 9, name: 'p' }
      await flush()
      assert.deepEqual(heard, ['first', 'third'])
    })

    it('a field that gave the object up hears no more of it', async () => {
      const store = make()
      store.picked = store.items[1]
      void store.picked!.name
      const picked = hear(store, 'picked')
      store.picked = null
      await flush()
      assert.equal(picked.take(), 1)

      store.items[1].name = 'B'
      await flush()
      assert.equal(picked.take(), 0)
    })

    it('a nested object of a row in two fields is heard under both', async () => {
      const store = make()
      store.picked = store.items[0]
      await flush()
      const items = hear(store, 'items')
      const picked = hear(store, 'picked')

      store.items[0].more!.city = 'Q'
      await flush()
      assert.equal(items.take(), 1)
      assert.equal(picked.take(), 1)
    })

    it('an object in the arrays of two rows is told to the lists of both', async () => {
      const store = make()
      const member = store.groups[0].members[0]
      store.groups[1].members.push(member)
      await flush()
      const groups = hear(store, 'groups')
      const first = listOf(store.groups[0], 'members')
      const second = listOf(store.groups[1], 'members')

      store.groups[0].members[0].name = 'M'
      await flush()
      assert.equal(groups.take(), 1)
      assert.deepEqual(first.rows(), ['10.name'])
      assert.deepEqual(second.rows(), ['10.name'])

      // The other way round, and again: both lists still follow it.
      store.groups[1].members[0].name = 'N'
      await flush()
      assert.equal(groups.take(), 1)
      assert.deepEqual(first.rows(), ['10.name'])
      assert.deepEqual(second.rows(), ['10.name'])
      first.off()
      second.off()
    })

    it('a list that gave the object up is told no more of it', async () => {
      const store = make()
      const member = store.groups[0].members[0]
      store.groups[1].members.push(member)
      await flush()
      const first = listOf(store.groups[0], 'members')
      const second = listOf(store.groups[1], 'members')
      store.groups[0].members.splice(0, 1)
      await flush()
      first.rows()
      second.rows()

      store.groups[1].members[0].name = 'M'
      await flush()
      assert.deepEqual(first.rows(), [], 'the array of the first group has it no more')
      assert.deepEqual(second.rows(), ['10.name'])
      first.off()
      second.off()
    })

    it('rows kept by a new array of the field are still followed', async () => {
      const store = make()
      const member = store.groups[0].members[0]
      store.groups[1].members.push(member)
      const groups = hear(store, 'groups')
      const rows = list(store, 'groups')
      // The rows of the groups stay: nothing reads the members again.
      store.groups = [rawValue(store.groups[1]), rawValue(store.groups[0])]
      await flush()
      groups.take()
      rows.rows()

      member.name = 'M'
      await flush()
      assert.equal(groups.take(), 1, 'the member is still below the field')
      store.groups[0].id = 'g2!'
      store.groups[1].id = 'g1!'
      await flush()
      assert.deepEqual(rows.rows().sort(), ['g1!.id', 'g2!.id'], 'the list follows the rows of the new array')
      rows.off()
    })

    it('what a getter returns is the values of the store, and is not followed for itself', async () => {
      const store = make()
      assert.equal(store.odd[0], store.items[0])
      assert.equal(store.odd[1], store.items[2])
      const items = hear(store, 'items')
      const odd = hear(store, 'odd')

      store.odd[1].name = 'C'
      await flush()
      assert.equal(items.take(), 1, 'the write was to a row that `items` has')
      assert.equal(odd.take(), 1, 'a handler of a getter is called after a change of the store')
      assert.equal(rawValue(store).items[2].name, 'C')

      // The array a getter gave is nothing the store has: a write to it tells no handler.
      store.odd.push({ id: 5, name: 'e' })
      await flush()
      assert.equal(items.take(), 0)
      assert.equal(store.odd.length, 2)
    })

    it('a list that reads its rows from the array is told of a write made through another field', async () => {
      const store = make()
      // Put in as they are: this store never handed them out under `fav`.
      rawValue(store).fav.push(rawValue(store).items[0], rawValue(store).items[2])
      const fav = list(store, 'fav', GEA_PROXY_RAW)

      store.items[0].name = 'A'
      store.items[1].name = 'B'
      await flush()
      assert.deepEqual(fav.rows(), ['1.name'], 'only the row that `fav` has')

      for (const row of store.items) row.name += '!'
      await flush()
      assert.deepEqual(fav.rows().sort(), ['1.name', '3.name'])

      fav.off()
      store.items[0].name = 'last'
      await flush()
      assert.equal(fav.calls, 0)
    })

    it('a burst reaches every row of the list it was written through', async () => {
      const store = make()
      rawValue(store).fav.push(rawValue(store).items[0])
      const fav = list(store, 'fav', GEA_PROXY_RAW)
      const seen: Row[] = []
      const off = store.observe(
        'items',
        (_value, changes) => {
          // What a list does: the rows the records name, or with a record that names none, every row.
          const named = changes?.length && changes.every((c) => c.row)
          for (const row of named ? changes.map((c) => c.row as Row) : rawValue(store).items) seen.push(row)
        },
        GEA_PROXY_RAW,
      )

      for (const row of store.items) row.name += '!'
      await flush()
      assert.deepEqual([...new Set(seen.map((row) => row.id))].sort(), [1, 2, 3])
      assert.deepEqual(fav.rows(), ['1.name'])
      fav.off()
      off()
    })

    it('a list is told of a write to a key of its row, and not of a write below the row', async () => {
      const store = make()
      rawValue(store).fav.push(rawValue(store).items[0], rawValue(store).items[2])
      const fav = list(store, 'fav')

      store.items[0].name = 'A'
      store.items[1].name = 'B'
      await flush()
      assert.deepEqual(fav.rows(), ['1.name'], 'only the row that `fav` has')

      // The object under `more` is no row: whoever shows the city follows that object.
      store.items[2].more!.city = 'Q'
      await flush()
      assert.equal(fav.calls, 0)
      store.items[2].more = { city: 'R' }
      await flush()
      assert.deepEqual(fav.rows(), ['3.more'])

      fav.off()
      store.items[0].name = 'last'
      await flush()
      assert.equal(fav.calls, 0)
    })

    it('an object put into a row after the row was shared is written through either field', async () => {
      const store = make()
      store.picked = store.items[1]
      void store.picked!.name
      store.items[1].more = { city: 'new' }
      await flush()
      const items = hear(store, 'items')
      const picked = hear(store, 'picked')

      store.picked!.more!.city = 'Q'
      await flush()
      assert.equal(items.take(), 1, 'heard under the list field')
      assert.equal(picked.take(), 1)

      store.items[1].more!.city = 'R'
      await flush()
      assert.equal(items.take(), 1)
      assert.equal(picked.take(), 1, '`picked` hears the write made below the row in the list')
    })

    it('a list that has the value of a field as a row is told of a write through the field', async () => {
      const store = make()
      store.picked = store.items[1]
      rawValue(store).fav.push(rawValue(store).items[1])
      const fav = list(store, 'fav')

      store.picked!.name = 'R'
      await flush()
      assert.deepEqual(fav.rows(), ['2.name'])
      fav.off()
    })

    it('objects that refer to each other are followed once', async () => {
      const store = make()
      const first = store.items[0] as Row & { more: { city: string; owner?: Row } }
      first.more.owner = store.items[0]
      store.picked = store.items[0]
      await flush()
      const items = hear(store, 'items')
      const picked = hear(store, 'picked')

      first.more.owner!.name = 'Z'
      await flush()
      assert.equal(rawValue(store).items[0].name, 'Z')
      assert.equal(items.take(), 1)
      assert.equal(picked.take(), 1)

      store.picked!.more!.city = 'far'
      await flush()
      assert.equal(items.take(), 1)
      assert.equal(picked.take(), 1)
    })
  })

  describe(`an object in two stores, the second a ${kind}`, () => {
    for (const [firstKind, makeFirst] of Object.entries(kinds)) {
      it(`a write through a ${firstKind} reaches it, and back`, async () => {
        const first = makeFirst()
        const second = make()
        second.picked = first.items[1]
        await flush()
        const there = hear(second, 'picked')
        const here = hear(first, 'items')

        first.items[1].name = 'B'
        await flush()
        assert.equal(there.take(), 1)
        assert.equal(here.take(), 1)

        second.picked!.name = 'C'
        await flush()
        assert.equal(here.take(), 1)
        assert.equal(there.take(), 1)
        assert.equal(rawValue(first).items[1].name, 'C')
        assert.equal(second.picked, first.items[1], 'one value for the object in both stores')
      })

      it(`its list of raw rows is told of a write through a ${firstKind}`, async () => {
        const first = makeFirst()
        const second = make()
        rawValue(second).fav.push(rawValue(first).items[0], rawValue(first).items[1])
        const fav = list(second, 'fav', GEA_PROXY_RAW)

        first.items[1].name = 'B'
        first.items[2].name = 'C'
        await flush()
        assert.deepEqual(fav.rows(), ['2.name'])

        const items = hear(first, 'items')
        first.items[0].name = 'A'
        await flush()
        await flush()
        assert.deepEqual(fav.rows(), ['1.name'])
        assert.equal(items.take(), 1)
        fav.off()
      })
    }
  })
}
