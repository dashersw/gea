import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { Store } from '../src/store'
import { CompiledLeanStore } from '../src/runtime/compiled-lean-store'
import { CompiledStore } from '../src/runtime/compiled-store'
import { GEA_PROXY_RAW } from '../src/runtime/symbols'

// What a store is given is not always an ordinary object it may write on: a
// row can be frozen, an array can be given to a second field, a field can
// hold a function. Each is read, written and reported like any other value.

const KINDS = ['Store', 'CompiledStore', 'CompiledLeanStore'] as const

function make(kind: (typeof KINDS)[number], state: Record<string, unknown>): any {
  if (kind === 'Store') return new Store(state)
  return Object.assign(new (kind === 'CompiledStore' ? CompiledStore : CompiledLeanStore)(), state)
}

async function flush() {
  await new Promise((resolve) => setTimeout(resolve, 0))
}

/** How often a handler of the application was called for a field since the last look. */
function hear(store: any, path: string) {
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

const row = (id: number) => ({ id, name: 'r' + id })

for (const kind of KINDS) {
  describe(`a method of an array of ${kind}, taken off the array`, () => {
    it('changes the array it was read from when it is called on nothing', async () => {
      const store = make(kind, { items: [row(1), row(2)], other: [row(9)] })
      const items = hear(store, 'items')
      const { push, splice } = store.items
      assert.equal(push(row(3)), 3)
      assert.equal(splice(0, 1)[0].id, 1)
      await flush()
      assert.deepEqual(
        store.items.map((item: any) => item.id),
        [2, 3],
      )
      assert.equal(items.take(), 1)
    })

    it('changes the array it is called on, when it is called on one', async () => {
      const store = make(kind, { items: [row(1), row(2)], other: [row(9)] })
      const other = hear(store, 'other')
      store.items.push.call(store.other, row(4))
      await flush()
      assert.deepEqual(
        store.other.map((item: any) => item.id),
        [9, 4],
      )
      assert.equal(store.items.length, 2)
      assert.equal(other.take(), 1)
    })
  })
}

for (const kind of KINDS) {
  describe(`frozen values in a ${kind}`, () => {
    it('a frozen tree is read like any other', () => {
      const tree = Object.freeze({
        user: Object.freeze({ city: 'Ankara', tags: Object.freeze(['a', 'b']) }),
        rows: Object.freeze([Object.freeze({ id: 1, more: Object.freeze({ n: 1 }) })]),
      })
      const store = make(kind, { deep: tree })

      assert.equal(store.deep.user.city, 'Ankara')
      assert.deepEqual(Object.keys(store.deep.user), ['city', 'tags'])
      assert.ok('city' in store.deep.user)
      assert.ok(Array.isArray(store.deep.user.tags))
      assert.equal(store.deep.user.tags.join(), 'a,b')
      assert.equal(store.deep.rows[0].more.n, 1)
      assert.equal(store.deep.rows.map((r: any) => r.id).join(), '1')
      assert.equal(JSON.stringify(store.deep), JSON.stringify(tree))
    })

    it('a write to a frozen object throws, as it does without a store', () => {
      const store = make(kind, { deep: Object.freeze({ user: Object.freeze({ city: 'Ankara' }) }) })
      assert.throws(() => (store.deep.user.city = 'Izmir'), TypeError)
      assert.equal(store.deep.user.city, 'Ankara')
    })

    it('a write inside a frozen row is made and reported', async () => {
      const meta = { n: 1 }
      const store = make(kind, { items: [Object.freeze({ id: 1, meta })] })
      const items = hear(store, 'items')
      assert.equal(store.items[0].meta.n, 1)

      store.items[0].meta.n = 2
      await flush()
      assert.equal(meta.n, 2)
      assert.equal(store.items[0].meta.n, 2)
      assert.equal(items.take(), 1)
    })

    it('frozen rows are replaced, added, moved and removed', async () => {
      const store = make(kind, { items: [Object.freeze(row(1)), Object.freeze(row(2))] })
      const items = hear(store, 'items')
      const names = () => store.items.map((r: any) => r.name).join()

      store.items[0] = Object.freeze({ id: 1, name: 'R1' })
      store.items.push(Object.freeze(row(3)))
      await flush()
      assert.equal(names(), 'R1,r2,r3')
      assert.ok(items.take() > 0)

      store.items.reverse()
      await flush()
      assert.equal(names(), 'r3,r2,R1')
      assert.ok(items.take() > 0)

      store.items.splice(0, 1)
      store.items = store.items.map((r: any) => Object.freeze({ ...r, name: r.name + '!' }))
      await flush()
      assert.equal(names(), 'r2!,R1!')
      assert.ok(items.take() > 0)
    })

    it('a sealed row is written', async () => {
      const sealed = Object.seal(row(1))
      const store = make(kind, { items: [sealed] })
      const items = hear(store, 'items')
      store.items[0].name = 'S'
      await flush()
      assert.equal(sealed.name, 'S')
      assert.equal(items.take(), 1)
    })
  })

  describe(`one array in two fields of a ${kind}`, () => {
    it('given to the second field later, and never read through it', async () => {
      const store = make(kind, { a: [row(1), row(2), row(3)], b: [] })
      const a = hear(store, 'a')
      const b = hear(store, 'b')

      store.b = store.a
      await flush()
      a.take()
      b.take()

      for (const change of [
        () => store.a.reverse(),
        () => store.a.push(row(4)),
        () => store.a.sort((x: any, y: any) => x.id - y.id),
        () => store.a.splice(0, 1),
        () => (store.a[0] = row(9)),
        () => (store.a[1].name = 'new'),
      ]) {
        change()
        await flush()
        assert.ok(a.take() > 0, `the first field hears ${change}`)
        assert.ok(b.take() > 0, `the second field hears ${change}`)
      }
      assert.equal(store.b.map((r: any) => r.id).join(), '9,3,4')
    })

    it('given to both fields at once', async () => {
      const store = make(kind, { a: [], b: [] })
      const a = hear(store, 'a')
      const b = hear(store, 'b')
      const rows = [row(1), row(2)]
      store.a = rows
      store.b = rows
      await flush()
      a.take()
      b.take()

      store.b.push(row(3))
      await flush()
      assert.ok(a.take() > 0)
      assert.ok(b.take() > 0)

      store.a.reverse()
      await flush()
      assert.ok(a.take() > 0)
      assert.ok(b.take() > 0)
      assert.equal(store.b.map((r: any) => r.id).join(), '3,2,1')
    })

    it('held by both fields from the start', async () => {
      const rows = [row(1), row(2)]
      const store = make(kind, { a: rows, b: rows })
      const a = hear(store, 'a')
      const b = hear(store, 'b')

      store.a.unshift(row(0))
      await flush()
      assert.ok(a.take() > 0)
      assert.ok(b.take() > 0)
    })

    it('the array a field was given is the one it holds', () => {
      const rows = [row(1), row(2)]
      const store = make(kind, { a: [] })
      store.a = rows
      assert.equal(store[GEA_PROXY_RAW].a, rows)
      rows.push(row(3))
      assert.equal(store.a.length, 3)
    })
  })

  describe(`a function in a field of a ${kind}`, () => {
    it('is reported when it is assigned, replaced and taken away', async () => {
      const store = make(kind, { handler: null })
      const runtime = hear(store, 'handler')
      const application = hear(store, 'handler', undefined)

      for (const value of [() => 1, () => 2, null]) {
        store.handler = value
        await flush()
        // A compiled store hands a function out bound to itself.
        assert.equal(store.handler?.(), value?.())
        assert.equal(runtime.take(), 1)
        assert.equal(application.take(), 1)
      }
    })
  })
}
