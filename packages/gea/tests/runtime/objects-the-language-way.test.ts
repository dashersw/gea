import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { Store } from '../../src/store'
import { CompiledLeanStore } from '../../src/runtime/compiled-lean-store'
import { CompiledStore } from '../../src/runtime/compiled-store'
import { createDisposer } from '../../src/runtime/disposer'
import { flush } from '../../src/runtime/slots'
import { withTracking } from '../../src/runtime/with-tracking'

// What the language lets a program do to an object, done to what a store
// has: freeze it, ask for its keys, define a key, inherit from it, keep it
// in a Map or a Set.

type Bag = Record<string, any>

const kinds: Record<string, (fields: Bag) => Bag> = {
  Store: (fields) => new Store(fields) as unknown as Bag,
  CompiledStore: (fields) => Object.assign(new CompiledStore(), fields) as unknown as Bag,
  CompiledLeanStore: (fields) => Object.assign(new CompiledLeanStore(), fields) as unknown as Bag,
}

const tick = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0))

/** A binding that runs `read` and keeps what it gave, with the number of runs. */
function binding(store: Bag, read: () => unknown): { value: unknown; runs: number } {
  const seen = { value: undefined as unknown, runs: 0 }
  withTracking(createDisposer(), store, () => {
    seen.runs++
    seen.value = read()
  })
  return seen
}

const has = (proto: object, name: string): boolean => name in proto

for (const [kind, make] of Object.entries(kinds)) {
  describe(`an object that is frozen, with ${kind}`, () => {
    it('is followed as before when it is frozen through the store', () => {
      const store = make({ cfg: { inner: { x: 1 }, rows: [{ n: 1 }] } })
      const x = binding(store, () => store.cfg.inner.x)
      const n = binding(store, () => store.cfg.rows[0].n)
      Object.freeze(store.cfg)
      Object.freeze(store.cfg.rows)
      flush()
      assert.equal(x.runs, 1, 'to freeze is no change')
      assert.equal(store.cfg.inner, store.cfg.inner)
      store.cfg.inner.x = 2
      store.cfg.rows[0].n = 5
      flush()
      assert.equal(x.value, 2)
      assert.equal(n.value, 5)
      assert.throws(() => {
        store.cfg.inner = {}
      }, TypeError)
    })

    it('can be frozen all the way down through the store', () => {
      const store = make({ cfg: { a: { b: { c: 1 } }, rows: [{ n: 1 }] } })
      const c = binding(store, () => store.cfg.a.b.c)
      const deep = (value: any): void => {
        Object.freeze(value)
        for (const key of Object.getOwnPropertyNames(value)) {
          const inside = value[key]
          if (inside && typeof inside === 'object' && !Object.isFrozen(inside)) deep(inside)
        }
      }
      deep(store.cfg)
      assert.equal(store.cfg.a.b.c, 1)
      assert.equal(store.cfg.rows[0].n, 1)
      assert.equal(c.runs, 1)
      store.cfg = { a: { b: { c: 2 } }, rows: [] }
      flush()
      assert.equal(c.value, 2)
    })

    it('is read without an error when it was frozen behind the store', () => {
      const cfg = { inner: { x: 1 }, rows: [{ n: 1 }] }
      const store = make({ cfg })
      assert.equal(store.cfg.inner.x, 1)
      assert.equal(store.cfg.rows[0].n, 1)
      Object.freeze(cfg)
      Object.freeze(cfg.rows)
      assert.equal(store.cfg.inner.x, 1)
      assert.equal(store.cfg.rows[0].n, 1)
      assert.deepEqual(JSON.parse(JSON.stringify(store.cfg)), { inner: { x: 1 }, rows: [{ n: 1 }] })
    })

    it('is followed when it came frozen and is frozen again through the store', () => {
      const store = make({ cfg: Object.freeze({ inner: { x: 1 } }) })
      const x = binding(store, () => store.cfg.inner.x)
      Object.freeze(store.cfg)
      store.cfg.inner.x = 2
      flush()
      assert.equal(x.value, 2)
    })
  })

  describe(`the keys of a store and of what it has, with ${kind}`, () => {
    it('tells whoever asked for the keys of the store when a field comes or goes', () => {
      const store = make({ a: 1 })
      const keys = binding(store, () => Object.keys(store).join())
      const there = binding(store, () => 'late' in store)
      const copy = binding(store, () => ({ ...store }).late)
      store.late = 5
      flush()
      assert.equal(keys.value, 'a,late')
      assert.equal(there.value, true)
      assert.equal(copy.value, 5)
      delete store.late
      flush()
      assert.equal(keys.value, 'a')
      assert.equal(there.value, false)
      const runs = keys.runs
      delete store.never
      store.a = 2
      flush()
      assert.equal(keys.runs, runs, 'a field that is written to is no key that came')
    })

    it('tells whoever read a field that is defined', () => {
      const store = make({ a: 1, b: 2 })
      const a = binding(store, () => store.a)
      const sum = binding(store, () => store.sum)
      Object.defineProperty(store, 'a', { value: 7, writable: true, enumerable: true, configurable: true })
      flush()
      assert.equal(a.value, 7)
      Object.defineProperty(store, 'sum', {
        get(this: Bag) {
          return this.a + this.b
        },
        enumerable: true,
        configurable: true,
      })
      flush()
      assert.equal(sum.value, 9, 'an accessor that came after the field was read')
      store.b = 3
      flush()
      assert.equal(sum.value, 10, 'what the accessor reads is followed')
      const runs = a.runs
      Object.defineProperty(store, 'a', { writable: true })
      flush()
      assert.equal(a.runs, runs, 'whether a field can be written is not what it gives')
    })

    it('counts a key that the prototype has as a key that comes', () => {
      const store = make({ o: {} })
      const keys = binding(store, () => Object.keys(store.o).join())
      store.o.constructor = 1
      store.o.toString = 2
      flush()
      assert.equal(keys.value, 'constructor,toString')
    })

    it('runs an accessor that is not listed with the value of the store', () => {
      const o = { a: 1, b: 2 }
      Object.defineProperty(o, 'sum', {
        get(this: Bag) {
          return this.a + this.b
        },
      })
      const store = make({ o })
      store.o.a = 3
      const sum = binding(store, () => store.o.sum)
      assert.equal(sum.value, 5)
      store.o.b = 10
      flush()
      assert.equal(sum.value, 13)
    })

    it('runs a getter of a class of arrays with the value of the store', () => {
      class Rows extends Array<{ n: number }> {
        get total(): number {
          return this.reduce((sum, row) => sum + row.n, 0)
        }
      }
      const store = make({ rows: Rows.from([{ n: 1 }, { n: 2 }]) })
      const total = binding(store, () => store.rows.total)
      assert.equal(total.value, 3)
      store.rows[0].n = 5
      flush()
      assert.equal(total.value, 7)
      store.rows.push({ n: 1 })
      flush()
      assert.equal(total.value, 8)
    })

    it('leaves the object alone when one that inherits from it is written to', () => {
      const store = make({ o: { x: 1 }, list: [1] })
      const x = binding(store, () => store.o.x)
      const child = Object.create(store.o)
      child.x = 2
      child.y = 3
      flush()
      assert.equal(store.o.x, 1)
      assert.equal('y' in store.o, false)
      assert.equal(child.x, 2)
      assert.equal(x.runs, 1)
      const over = Object.create(store.list)
      over[0] = 9
      assert.equal(store.list[0], 1)
    })
  })

  describe(`what a Map and a Set keep, with ${kind}`, () => {
    it('keeps the object itself for a member that came as the value of a store', () => {
      const row = { id: 1 }
      const store = make({ items: [row], sel: new Set(), by: new Map() })
      store.sel.add(store.items[0])
      store.by.set(store.items[0], store.items[0])
      assert.equal(store.sel.has(row), true)
      assert.equal(store.sel.has(store.items[0]), true)
      assert.equal(store.by.has(row), true)
      assert.equal(store.by.get(row), store.items[0])
      store.sel.add(row)
      assert.equal(store.sel.size, 1)
      assert.equal(Array.from(store.sel)[0], store.items[0])
      assert.equal(Array.from(store.by.keys())[0], store.items[0])
      assert.equal(Array.from(store.by.entries())[0][0], store.items[0])
      assert.equal(Array.from(store.by)[0][0], store.items[0])
      store.by.forEach((value: unknown, key: unknown) => {
        assert.equal(key, store.items[0])
        assert.equal(value, store.items[0])
      })
      assert.equal(store.sel.delete(row), true)
      assert.equal(store.sel.size, 0)
    })

    it('finds a member in a Set the application filled with values of the store', () => {
      const row = { id: 1 }
      const store = make({ items: [row], sel: null, by: null })
      store.sel = new Set([store.items[0]])
      store.by = new Map([[store.items[0], 'one']])
      assert.equal(store.sel.has(row), true)
      assert.equal(store.by.get(row), 'one')
      store.sel.add(row)
      assert.equal(store.sel.size, 1)
      assert.equal(store.sel.delete(row), true)
    })

    it('follows what the key of a Map has', () => {
      const row = { id: 1, name: 'a' }
      const store = make({ by: new Map([[row, 1]]) })
      const names = binding(store, () =>
        Array.from(store.by.entries() as Iterable<[Bag, number]>)
          .map(([key]) => key.name)
          .join(),
      )
      Array.from(store.by.keys() as Iterable<Bag>)[0].name = 'b'
      flush()
      assert.equal(names.value, 'b')
    })

    it('tells of a key that getOrInsert put in', { skip: !has(Map.prototype, 'getOrInsert') }, () => {
      const store = make({ by: new Map<string, unknown>() })
      const size = binding(store, () => store.by.size)
      const row = store.by.getOrInsert('a', { n: 1 })
      flush()
      assert.equal(size.value, 1)
      const n = binding(store, () => store.by.get('a').n)
      row.n = 2
      flush()
      assert.equal(n.value, 2)
      store.by.getOrInsert('a', { n: 9 })
      store.by.getOrInsertComputed('b', () => ({ n: 3 }))
      flush()
      assert.equal(size.value, 2)
      assert.equal(store.by.get('a').n, 2)
    })

    it('reads a Set through the methods that take another', { skip: !has(Set.prototype, 'union') }, () => {
      const one = { id: 1, name: 'a' }
      const two = { id: 2, name: 'b' }
      const store = make({ items: [one, two], sel: new Set([one]), other: new Set([two]) })
      const all = binding(store, () =>
        Array.from(store.sel.union(store.other) as Set<Bag>)
          .map((row) => row.name)
          .join(),
      )
      const inside = binding(store, () => store.sel.isSubsetOf(store.other))
      assert.equal(all.value, 'a,b')
      assert.equal(inside.value, false)
      assert.equal(Array.from(store.sel.union(store.other))[0], store.items[0])
      assert.equal(store.sel.union(new Set([store.items[0]])).size, 1, 'the value of a member is the member')
      store.items[0].name = 'A'
      flush()
      assert.equal(all.value, 'A,b')
      store.other.add(one)
      flush()
      assert.equal(inside.value, true)
      store.sel.add(two)
      flush()
      assert.equal(all.value, 'A,b')
      assert.equal(store.sel.intersection(store.other).size, 2)
    })
  })

  describe(`what an observer is called with, with ${kind}`, () => {
    it('is the value the store hands out', async () => {
      const store = make({ u: { name: 'a' }, items: [{ id: 1 }] })
      const seen: unknown[] = []
      store.observe('u', (value: unknown) => seen.push(value))
      store.observe('items', (value: unknown) => seen.push(value))
      store.observe('u.name', (value: unknown) => seen.push(value))
      store.u = { name: 'b' }
      store.items.push({ id: 2 })
      await tick()
      assert.equal(seen.length, 3)
      assert.equal(seen[0], store.u)
      assert.equal(seen[1], 'b')
      assert.equal(seen[2], store.items)
    })

    it('is nothing for a path that ends early', async () => {
      const store = make({ u: { b: { c: 1 } } })
      const seen: unknown[] = []
      store.observe('u.b.c', (value: unknown) => seen.push(value))
      store.u.b.c = 2
      await tick()
      store.u.b = null
      await tick()
      store.u = null
      await tick()
      store.u = { b: { c: null } }
      await tick()
      assert.deepEqual(seen, [2, undefined, undefined, null])
    })
  })
}

describe('the record of several writes of one field of a plain Store', () => {
  it('says what the field had before the first and has after the last', async () => {
    const store = new Store({ k: 0, u: { name: 'a' } as Bag }) as unknown as Bag
    const records: Bag[] = []
    const values: unknown[] = []
    store.observe('k', (value: unknown, changes: Bag[]) => {
      values.push(value)
      records.push(...changes)
    })
    store.observe('u', (_value: unknown, changes: Bag[]) => records.push(...changes))
    store.k = 3
    store.k = 4
    store.k = 5
    const first = store.u
    store.u.name = 'b'
    const second = { name: 'c' }
    store.u = second
    await tick()
    assert.deepEqual(values, [5])
    assert.equal(records.length, 2)
    assert.equal(records[0].previousValue, 0)
    assert.equal(records[0].newValue, 5)
    assert.equal(records[1].previousValue.name, 'b')
    assert.equal(records[1].newValue, second)
    assert.notEqual(first, store.u)
  })
})

const bases: [string, new () => object][] = [
  ['Store', Store as unknown as new () => object],
  ['CompiledStore', CompiledStore as unknown as new () => object],
  ['CompiledLeanStore', CompiledLeanStore as unknown as new () => object],
]

for (const [kind, Base] of bases) {
  describe(`a class of stores, with ${kind}`, () => {
    it('tells whoever read a field that is written through super', () => {
      class Counter extends (Base as new () => Bag) {
        x = 1
        put(value: number): void {
          super.x = value
        }
      }
      const store = new Counter()
      const x = binding(store, () => store.x)
      store.put(5)
      flush()
      assert.equal(x.value, 5)
      store.put(5)
      flush()
      assert.equal(x.runs, 2)
      assert.deepEqual(Object.keys(store), ['x'])
    })

    it('goes on calling observers when a getter that is observed throws', async () => {
      class Sum extends (Base as new () => Bag) {
        n = 0
        get tenfold(): number {
          if (this.n === 1) throw new Error('not now')
          return this.n * 10
        }
      }
      const store = new Sum()
      const seen: unknown[] = []
      store.observe('tenfold', (value: unknown) => seen.push(value))
      store.observe('n', (value: unknown) => seen.push(`n${value}`))
      store.n = 1
      await tick()
      store.n = 2
      await tick()
      assert.deepEqual(seen, ['n1', 'n2', 20])
    })
  })
}

for (const [kind, make] of Object.entries(kinds)) {
  describe(`an object with a key that cannot change, with ${kind}`, () => {
    it('hands out what the key holds as every store does, when the object came with it', () => {
      const cfg: Bag = { a: 1 }
      Object.defineProperty(cfg, 'inner', { value: { n: 1 }, enumerable: true })
      Object.defineProperty(cfg, 'tags', { value: ['a'] })
      const store = make({ cfg })
      const n = binding(store, () => store.cfg.inner.n)
      const tags = binding(store, () => store.cfg.tags.join())
      const a = binding(store, () => store.cfg.a)
      assert.equal(n.value, 1)
      assert.notEqual(store.cfg.inner, cfg.inner)
      assert.equal(store.cfg.inner, store.cfg.inner)
      store.cfg.inner.n = 2
      store.cfg.tags.push('b')
      store.cfg.a = 5
      flush()
      assert.equal(n.value, 2)
      assert.equal(tags.value, 'a,b')
      assert.equal(a.value, 5)
      assert.equal(cfg.a, 5)
      assert.throws(() => {
        store.cfg.inner = {}
      }, TypeError)
      const d = Object.getOwnPropertyDescriptor(store.cfg, 'inner')!
      assert.equal(d.writable, false)
      assert.equal(d.configurable, false)
      assert.equal(d.value, store.cfg.inner)
      assert.deepEqual(Object.keys(store.cfg), ['a', 'inner'])
      assert.equal(Object.isExtensible(store.cfg), true)
      store.cfg.more = { m: 1 }
      assert.equal(store.cfg.more.m, 1)
      assert.deepEqual(Object.keys(store.cfg), ['a', 'inner', 'more'])
    })

    it('hands out a fixed element of an array as every store does', () => {
      const rows: Bag[] = [{ n: 1 }, { n: 2 }]
      Object.defineProperty(rows, 0, { writable: false, configurable: false })
      const store = make({ rows })
      const n = binding(store, () => store.rows[0].n + store.rows.length)
      store.rows[0].n = 5
      store.rows.push({ n: 3 })
      flush()
      assert.equal(n.value, 8)
      assert.equal(rows.length, 3)
      assert.deepEqual(Object.keys(store.rows), ['0', '1', '2'])
      assert.equal(Object.getOwnPropertyDescriptor(store.rows, 'length')!.value, 3)
    })

    it('reads a key that was fixed behind the store, and follows what it holds from the next read on', () => {
      const cfg: Bag = { inner: { n: 1 } }
      const store = make({ cfg })
      const n = binding(store, () => store.cfg.inner.n)
      Object.defineProperty(cfg, 'inner', { writable: false, configurable: false })
      assert.equal(store.cfg.inner.n, 1)
      store.cfg.inner.n = 2
      flush()
      assert.equal(n.value, 2)
    })

    it('runs a binding again that was the first to read a key fixed behind the store', () => {
      const cfg: Bag = { inner: { n: 1 } }
      const store = make({ cfg })
      assert.equal(store.cfg.inner.n, 1)
      Object.defineProperty(cfg, 'inner', { writable: false, configurable: false })
      const n = binding(store, () => store.cfg.inner.n)
      flush()
      store.cfg.inner.n = 7
      flush()
      assert.equal(n.value, 7)
    })

    it('describes a key with what a read of it hands out', () => {
      const store = make({ cfg: { inner: { n: 1 }, a: 1 } })
      assert.equal(Object.getOwnPropertyDescriptor(store.cfg, 'inner')!.value, store.cfg.inner)
      assert.equal(Object.getOwnPropertyDescriptors(store.cfg).inner.value, store.cfg.inner)
      const a = binding(store, () => Object.getOwnPropertyDescriptor(store.cfg, 'a')!.value)
      store.cfg.a = 2
      flush()
      assert.equal(a.value, 2)
    })
  })

  describe(`an object that is closed, with ${kind}`, () => {
    it('follows what a frozen object holds when it was frozen behind the store', () => {
      const cfg = { inner: { n: 1 }, rows: [{ n: 1 }] }
      const store = make({ cfg })
      const n = binding(store, () => store.cfg.inner.n)
      const r = binding(store, () => store.cfg.rows[0].n)
      const before = store.cfg
      Object.freeze(cfg)
      Object.freeze(cfg.rows)
      store.cfg.inner.n = 2
      store.cfg.rows[0].n = 9
      flush()
      assert.equal(n.value, 2)
      assert.equal(r.value, 9)
      assert.equal(store.cfg, store.cfg)
      assert.equal(Object.isFrozen(store.cfg), true)
      assert.equal(Object.isFrozen(store.cfg.rows), true)
      // The value read before the object was frozen still reads.
      assert.equal(before.inner.n, 2)
      assert.equal(Object.isFrozen(before), true)
    })

    it('keeps its value when it is frozen through the store', () => {
      const store = make({ cfg: { inner: { n: 1 } } })
      const before = store.cfg
      Object.freeze(store.cfg)
      assert.equal(store.cfg, before)
      assert.equal(Object.isFrozen(store.cfg), true)
      Object.preventExtensions(store.cfg.inner)
      assert.equal(store.cfg.inner, before.inner)
    })

    it('says that it is frozen when it came frozen', () => {
      const cfg = Object.freeze({ a: 1, inner: { n: 1 }, rows: Object.freeze([{ n: 1 }]) })
      const store = make({ cfg })
      assert.equal(Object.isFrozen(store.cfg), true)
      assert.equal(Object.isSealed(store.cfg), true)
      assert.equal(Object.isExtensible(store.cfg), false)
      assert.equal(Object.isFrozen(store.cfg.rows), true)
      assert.equal(Array.isArray(store.cfg.rows), true)
      assert.equal(store.cfg.rows.length, 1)
      const d = Object.getOwnPropertyDescriptor(store.cfg, 'a')!
      assert.equal(d.writable, false)
      assert.equal(d.configurable, false)
      assert.deepEqual(Object.keys(store.cfg), ['a', 'inner', 'rows'])
      assert.deepEqual(JSON.parse(JSON.stringify(store.cfg)), { a: 1, inner: { n: 1 }, rows: [{ n: 1 }] })
      const n = binding(store, () => store.cfg.inner.n + store.cfg.rows[0].n)
      store.cfg.inner.n = 2
      store.cfg.rows[0].n = 3
      flush()
      assert.equal(n.value, 5)
      assert.throws(() => {
        store.cfg.a = 2
      }, TypeError)
      assert.throws(() => {
        store.cfg.b = 2
      }, TypeError)
      assert.throws(() => {
        delete store.cfg.a
      }, TypeError)
      assert.throws(() => {
        store.cfg.rows.push({ n: 2 })
      }, TypeError)
      assert.equal('a' in store.cfg, true)
      assert.equal('b' in store.cfg, false)
    })

    it('says that it is sealed when it came sealed, and is written as before', () => {
      const cfg = Object.seal({ a: 1, inner: { n: 1 } })
      const store = make({ cfg })
      assert.equal(Object.isSealed(store.cfg), true)
      assert.equal(Object.isFrozen(store.cfg), false)
      const a = binding(store, () => store.cfg.a)
      const n = binding(store, () => store.cfg.inner.n)
      store.cfg.a = 2
      store.cfg.inner = { n: 5 }
      flush()
      assert.equal(a.value, 2)
      assert.equal(n.value, 5)
      assert.equal(Object.getOwnPropertyDescriptor(store.cfg, 'a')!.value, 2)
      assert.throws(() => {
        store.cfg.b = 1
      }, TypeError)
      Object.freeze(store.cfg)
      assert.equal(Object.isFrozen(store.cfg), true)
      store.cfg.inner.n = 6
      flush()
      assert.equal(n.value, 6)
    })

    it('loses a key that can go when it only takes no new one', () => {
      const cfg: Bag = Object.preventExtensions({ a: 1, b: 2 })
      const store = make({ cfg })
      const keys = binding(store, () => Object.keys(store.cfg).join())
      assert.equal(Object.isExtensible(store.cfg), false)
      delete store.cfg.a
      flush()
      assert.equal(keys.value, 'b')
      assert.equal('a' in store.cfg, false)
      assert.equal(Object.isSealed(store.cfg), false)
    })
  })

  describe(`a Map, a Set and a Date that are frozen, with ${kind}`, () => {
    it('are followed like the ones that are not', () => {
      const byId = Object.freeze(new Map([['a', { n: 1 }]]))
      const tags = Object.freeze(new Set(['x']))
      const when = Object.freeze(new Date(0))
      const store = make({ byId, tags, when })
      const n = binding(store, () => store.byId.get('a').n)
      const size = binding(store, () => store.byId.size + store.tags.size)
      const time = binding(store, () => store.when.getTime())
      const list = binding(store, () => [...store.tags].join())
      store.byId.get('a').n = 2
      store.byId.set('b', { n: 5 })
      store.tags.add('y')
      store.when.setTime(1000)
      flush()
      assert.equal(n.value, 2)
      assert.equal(size.value, 4)
      assert.equal(time.value, 1000)
      assert.equal(list.value, 'x,y')
      assert.equal(byId.size, 2)
      assert.equal(store.byId, store.byId)
      assert.equal(store.byId.set, store.byId.set)
      assert.ok(store.byId instanceof Map)
      assert.ok(store.tags instanceof Set)
      assert.ok(store.when instanceof Date)
      assert.equal(Object.isFrozen(store.byId), true)
      assert.equal(new Date(store.when).getTime(), 1000)
      assert.equal(Number(store.when), 1000)
      assert.equal(new Map(store.byId).size, 2)
      assert.equal(store.when.constructor, Date)
    })

    it('are kept as the objects themselves where they are stored again', () => {
      const tags = Object.freeze(new Set(['x']))
      const store = make({ tags, other: null, list: [], byTag: new Map() })
      store.other = store.tags
      store.list.push(store.tags)
      store.byTag.set(store.tags, 1)
      assert.equal(store.other, store.tags)
      assert.equal(store.list.indexOf(store.tags), 0)
      assert.equal(store.list[0], store.tags)
      assert.equal(store.byTag.get(tags), 1)
      assert.equal([...store.byTag.keys()][0], store.tags)
      const seen = binding(store, () => store.other.has('z'))
      store.tags.add('z')
      flush()
      assert.equal(seen.value, true)
    })
  })
}
