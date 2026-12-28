import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { Store } from '../../src/store'
import { CompiledLeanStore } from '../../src/runtime/compiled-lean-store'
import { CompiledStore } from '../../src/runtime/compiled-store'
import { createDisposer } from '../../src/runtime/disposer'
import { createItemObservable, createItemProxy, observeItem, readItem } from '../../src/runtime/keyed-list/item-obs'
import { withTracking } from '../../src/runtime/with-tracking'

// A binding inside a list row reads its row from the list. When anything in
// the row or below it changes, the binding runs again with the row: the list
// updates the row, and the store tells a row that no list updated. So the
// binding does not follow the field of the list at the store too: a change to
// one row would otherwise run every binding of every row.

interface Row {
  id: number
  name: string
  more: { city: string }
}

interface Shape {
  items: Row[]
  pairs: [string, number][]
  picked: Row | null
  observe(path: string, handler: () => void): () => void
}

function rows(): Row[] {
  return [
    { id: 1, name: 'a', more: { city: 'X' } },
    { id: 2, name: 'b', more: { city: 'Y' } },
    { id: 3, name: 'c', more: { city: 'Z' } },
  ]
}

const kinds: Record<string, () => Shape> = {
  Store: () => {
    class S extends Store {
      items = rows()
      pairs: [string, number][] = [
        ['x', 1],
        ['y', 2],
      ]
      picked: Row | null = null
    }
    return new S() as unknown as Shape
  },
  CompiledStore: () => {
    class S extends CompiledStore {
      items = rows()
      pairs: [string, number][] = [
        ['x', 1],
        ['y', 2],
      ]
      picked: Row | null = null
    }
    return new S() as unknown as Shape
  },
  CompiledLeanStore: () => {
    class S extends CompiledLeanStore {
      items = rows()
      pairs: [string, number][] = [
        ['x', 1],
        ['y', 2],
      ]
      picked: Row | null = null
    }
    return new S() as unknown as Shape
  },
}

async function flush() {
  await new Promise((resolve) => setTimeout(resolve, 0))
}

for (const [kind, make] of Object.entries(kinds)) {
  describe(`a binding in a list row over ${kind}`, () => {
    it('runs with its row, not with every change to the list', async () => {
      const store = make()
      const row = createItemObservable(store.items[0])
      const seen: string[] = []
      withTracking(createDisposer(), store, () => seen.push(`${readItem(row).name} ${readItem(row).more.city}`))
      assert.deepEqual(seen, ['a X'])

      store.items[1].name = 'B'
      store.items.push({ id: 4, name: 'd', more: { city: 'W' } })
      await flush()
      assert.deepEqual(seen, ['a X'], 'a change to another row does not run it')

      store.items[0].more.city = 'Q'
      await flush()
      assert.deepEqual(seen, ['a X', 'a Q'], 'no list updated the row, so the store told it')

      store.items[0].name = 'A'
      await flush()
      assert.deepEqual(seen, ['a X', 'a Q', 'A Q'])
    })

    it('is not told by the store when a list updated its row in the same notification', async () => {
      const store = make()
      const row = createItemObservable(store.items[0])
      const seen: string[] = []
      withTracking(createDisposer(), store, () => seen.push(readItem(row).more.city))
      // What a list does for a row that a change names.
      store.observe('items', () => row._fire())
      store.items[0].more.city = 'Q'
      await flush()
      assert.deepEqual(seen, ['X', 'Q'])
    })

    it('is told when the row was written through another field', async () => {
      const store = make()
      store.picked = store.items[0]
      await flush()
      const row = createItemObservable(store.items[0])
      const seen: string[] = []
      withTracking(createDisposer(), store, () => seen.push(`${readItem(row).name} ${readItem(row).more.city}`))
      store.picked!.name = 'A'
      await flush()
      assert.deepEqual(seen, ['a X', 'A X'])
      store.picked!.more.city = 'Q'
      await flush()
      assert.deepEqual(seen, ['a X', 'A X', 'A Q'])
    })

    it('a row that shows the value of a field is told of a change below it', async () => {
      const store = make()
      store.picked = { id: 9, name: 'p', more: { city: 'P' } }
      await flush()
      const row = createItemObservable(store.picked!)
      const seen: string[] = []
      withTracking(createDisposer(), store, () => seen.push(`${readItem(row).name} ${readItem(row).more.city}`))
      store.picked!.more.city = 'Q'
      await flush()
      store.picked!.name = 'P'
      await flush()
      assert.deepEqual(seen, ['p P', 'p Q', 'P Q'])
    })

    it('a row that shows another object now is no longer told of the first', async () => {
      const store = make()
      const row = createItemObservable(store.items[0])
      const seen: string[] = []
      withTracking(createDisposer(), store, () => seen.push(readItem(row).name))
      row.current = store.items[1]
      row._fire()
      store.items[0].name = 'A'
      await flush()
      assert.deepEqual(seen, ['a', 'b'])
      store.items[1].name = 'B'
      await flush()
      assert.deepEqual(seen, ['a', 'b', 'B'])
    })

    it('follows the store itself when its row is an array, which no record names', async () => {
      const store = make()
      const row = createItemObservable(store.pairs[0])
      const seen: string[] = []
      withTracking(createDisposer(), store, () => seen.push(`${readItem(row)[0]}=${readItem(row)[1]}`))
      store.pairs[0][1] = 7
      await flush()
      assert.deepEqual(seen, ['x=1', 'x=7'])
    })

    it('reads its row through the stand-in the same way', async () => {
      const store = make()
      const row = createItemObservable(store.items[0])
      const item = createItemProxy(row)
      let runs = 0
      withTracking(createDisposer(), store, () => {
        runs++
        void item.more.city
      })
      store.items[2].more.city = 'V'
      await flush()
      assert.equal(runs, 1)
      store.items[0].more.city = 'Q'
      await flush()
      assert.equal(runs, 2)
    })

    it('still follows what it reads beside its row', async () => {
      const store = make()
      const row = createItemObservable(store.items[0])
      const other = store.items[1]
      const all = store.items
      const seen: string[] = []
      withTracking(createDisposer(), store, () => seen.push(`${readItem(row).name} ${other.name} ${all.length}`))
      assert.deepEqual(seen, ['a b 3'])

      store.items[1].name = 'B'
      await flush()
      assert.deepEqual(seen, ['a b 3', 'a B 3'])

      store.items.push({ id: 4, name: 'd', more: { city: 'W' } })
      await flush()
      assert.deepEqual(seen, ['a b 3', 'a B 3', 'a B 4'])
    })

    it('with two rows read, still follows what is in neither of them', async () => {
      const store = make()
      const first = createItemObservable(store.items[0])
      const second = createItemObservable(store.items[1])
      const all = store.items
      const pairs = store.pairs
      const seen: string[] = []
      withTracking(createDisposer(), store, () =>
        seen.push(`${readItem(first).name} ${readItem(second).more.city} ${all.length} ${pairs[0][1]}`),
      )
      assert.deepEqual(seen, ['a Y 3 1'])

      store.items.push({ id: 4, name: 'd', more: { city: 'W' } })
      await flush()
      assert.deepEqual(seen, ['a Y 3 1', 'a Y 4 1'])

      store.pairs[0][1] = 7
      await flush()
      assert.deepEqual(seen, ['a Y 3 1', 'a Y 4 1', 'a Y 4 7'])

      store.items[1].more.city = 'Q'
      await flush()
      assert.equal(seen[seen.length - 1], 'a Q 4 7', 'the second row is told as the first is')
    })

    it('follows a field of the store read next to the row', async () => {
      const store = make()
      const row = createItemObservable(store.items[0])
      const seen: boolean[] = []
      withTracking(createDisposer(), store, () => seen.push(store.picked?.id === readItem(row).id))
      store.picked = store.items[0]
      await flush()
      assert.deepEqual(seen, [false, true])
    })

    it('a list in a row follows the store below the row, for the records of a change', async () => {
      const store = make()
      const row = createItemObservable(store.items[0])
      let runs = 0
      const list = () => {
        runs++
        void readItem(row).more.city
      }
      withTracking(createDisposer(), store, list, false, true)
      store.items[0].more.city = 'Q'
      await flush()
      assert.equal(runs, 2)
    })

    it('an inner binding does not pass its row to the one around it', async () => {
      const store = make()
      const row = createItemObservable(store.items[0])
      const other = store.items[1]
      let outer = 0
      withTracking(createDisposer(), store, () => {
        outer++
        withTracking(createDisposer(), store, () => void readItem(row).name)
        void other.name
      })
      store.items[1].name = 'B'
      await flush()
      assert.equal(outer, 2)
    })

    it('runs again for what it wrote itself to a slot it had just read for the first time', async () => {
      const store = make()
      const seen: string[] = []
      const d = createDisposer()
      withTracking(d, store, () => {
        const row = store.picked
        if (!row) return void seen.push('none')
        seen.push(row.name)
        if (row.name === 'b') row.name = 'B'
      })
      store.picked = store.items[1]
      await flush()
      assert.deepEqual(seen, ['none', 'b', 'B'])
      d.dispose()
    })

    it('does not run again for a write it made before it read the slot', async () => {
      const store = make()
      const seen: string[] = []
      const d = createDisposer()
      let stamp = 0
      withTracking(d, store, () => {
        if (!store.picked) return
        store.picked.name = 'stamp ' + ++stamp
        seen.push(store.picked.name)
      })
      store.picked = store.items[1]
      await flush()
      assert.deepEqual(seen, ['stamp 1'])
      d.dispose()
    })

    it('does not run once it is disposed, even inside the round that disposed it', async () => {
      const store = make()
      const disposer = createDisposer()
      store.observe('picked', () => disposer.dispose())
      let runs = 0
      withTracking(disposer, store, () => {
        runs++
        void store.picked
      })
      store.observe('picked', () => {})
      store.picked = store.items[1]
      await flush()
      assert.equal(runs, 1)
    })

    it('an error of a binding is reported when the update is over, unless the binding is gone by then', async () => {
      const store = make()
      const reported: unknown[] = []
      const before = (globalThis as { reportError?: unknown }).reportError
      ;(globalThis as { reportError?: unknown }).reportError = (error: unknown) => reported.push(error)
      try {
        // The binding inside runs before the one around it, which takes it away.
        const outer = createDisposer()
        let inner = outer.child()
        const read = () => {
          void store.picked!.name
        }
        withTracking(outer, store, () => {
          const shown = !!store.picked
          inner.dispose()
          inner = outer.child()
          if (shown) withTracking(inner, store, read)
        })
        // One that stays, beside it.
        const stays = createDisposer()
        let runs = 0
        withTracking(stays, store, () => {
          runs++
          if (runs > 1) void store.picked!.name
          else void store.picked
        })

        store.picked = store.items[0]
        await flush()
        assert.deepEqual(reported, [])

        store.picked = null
        // Nothing is reported while the update is under way.
        assert.deepEqual(reported, [])
        await flush()
        assert.equal(reported.length, 1)
        assert.ok(reported[0] instanceof TypeError)

        // It is told again the next time it cannot read.
        store.picked = store.items[1]
        await flush()
        store.picked = null
        await flush()
        assert.equal(reported.length, 2)
        outer.dispose()
        stays.dispose()
      } finally {
        ;(globalThis as { reportError?: unknown }).reportError = before
      }
    })
  })
}

// Which item a row shows is a slot of the row: a reader subscribes to it,
// and is told when the row comes to show another item. What is written to
// the item itself, its readers follow through the item.
describe('a row and the item it shows', () => {
  it('tells its readers once when it shows another item', async () => {
    const row = createItemObservable({ id: 1 })
    let runs = 0
    observeItem(row, () => runs++)
    row.current = { id: 2 }
    row._fire()
    row._fire()
    assert.equal(runs, 0, 'a reader runs when the code that wrote is done')
    await flush()
    assert.equal(runs, 1)
  })

  it('tells no one while it shows the same item', async () => {
    const item = { id: 1 }
    const row = createItemObservable(item)
    let runs = 0
    observeItem(row, () => runs++)
    row._fire()
    row.current = item
    row._fire()
    await flush()
    assert.equal(runs, 0)
  })

  it('tells a row of primitives when the value differs', async () => {
    const row = createItemObservable('a')
    const seen: string[] = []
    observeItem(row, () => seen.push(row.current))
    row.current = 'b'
    row._fire()
    await flush()
    row.current = 'b'
    row._fire()
    await flush()
    assert.deepEqual(seen, ['b'])
  })

  it('does not tell an observer that left, and tells one that subscribes anew once a change', async () => {
    const row = createItemObservable({ id: 1 })
    const seen: string[] = []
    const off = observeItem(row, () => seen.push('left'))
    off()
    off()
    let again = () => {}
    const anew = () => {
      seen.push('anew')
      again()
      again = observeItem(row, anew)
    }
    again = observeItem(row, anew)
    observeItem(row, () => seen.push('last'))
    row.current = { id: 2 }
    row._fire()
    await flush()
    assert.deepEqual(seen, ['anew', 'last'])
    row.current = { id: 3 }
    row._fire()
    await flush()
    assert.deepEqual(seen, ['anew', 'last', 'last', 'anew'])
  })

  it('a binding that reads the row through it follows the item it shows now', async () => {
    const store = new Store({ items: [{ name: 'a' }, { name: 'b' }] }) as any
    const row = createItemObservable(store.items[0])
    const item = createItemProxy(row) as { name: string }
    const seen: string[] = []
    const d = createDisposer()
    withTracking(d, store, () => seen.push(item.name))
    store.items[0].name = 'a2'
    await flush()
    row.current = store.items[1]
    row._fire()
    await flush()
    store.items[0].name = 'a3'
    store.items[1].name = 'b2'
    await flush()
    assert.deepEqual(seen, ['a', 'a2', 'b', 'b2'])
    d.dispose()
  })
})
