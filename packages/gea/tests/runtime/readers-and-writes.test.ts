import assert from 'node:assert/strict'
import { afterEach, beforeEach, describe, it } from 'node:test'
import { Store } from '../../src/store'
import { CompiledLeanStore } from '../../src/runtime/compiled-lean-store'
import { CompiledStore } from '../../src/runtime/compiled-store'
import { createDisposer } from '../../src/runtime/disposer'
import { GEA_ROW_LIST } from '../../src/runtime/internal-symbols'
// A store answers for a list through what follows rows: a build has it with its first list.
import '../../src/runtime/list-notes'
import { trackedValue } from '../../src/runtime/reactive-content'
import { enqueue, flush } from '../../src/runtime/slots'
import { withTracking } from '../../src/runtime/with-tracking'

// What a write tells, and what it does not: a write that changes nothing, a
// binding that is told by what it writes itself, a binding that takes itself
// away, a silent write, and a search in an array that came inside an object.

interface Row {
  id: number
  name: string
}

interface Shape {
  n: number
  m: number
  x: number
  items: Row[]
  nums: number[]
  empty: number[]
  user: { name: string; more: { city: string } } | null
  sel: { rows: Row[] } | null
  observe(path: string, handler: (value: any, changes?: any[]) => void, internal?: symbol): () => void
  silent(fn: () => void): void
}

function fields() {
  return {
    n: 0,
    m: 0,
    x: NaN,
    items: [
      { id: 1, name: 'a' },
      { id: 2, name: 'b' },
      { id: 3, name: 'c' },
    ],
    nums: [1, 2, 3],
    empty: [] as number[],
    user: { name: 'u', more: { city: 'X' } },
    sel: null,
  }
}

const kinds: Record<string, () => Shape> = {
  Store: () => new Store(fields()) as unknown as Shape,
  CompiledStore: () => Object.assign(new CompiledStore(), fields()) as unknown as Shape,
  CompiledLeanStore: () => Object.assign(new CompiledLeanStore(), fields()) as unknown as Shape,
}

const tick = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0))

let errors: unknown[] = []
let reported: unknown
beforeEach(() => {
  errors = []
  reported = (globalThis as any).reportError
  ;(globalThis as any).reportError = (error: unknown) => errors.push(error)
})
afterEach(() => {
  ;(globalThis as any).reportError = reported
})

for (const [kind, make] of Object.entries(kinds)) {
  describe(`a write that changes nothing, with ${kind}`, () => {
    const cases: [string, (s: Shape) => void][] = [
      ['a sort of what is in order', (s) => s.nums.sort()],
      ['a sort of rows in order', (s) => s.items.sort((a, b) => a.id - b.id)],
      ['a reverse of one value', (s) => s.empty.reverse()],
      ['a pop of nothing', (s) => s.empty.pop()],
      ['a shift of nothing', (s) => s.empty.shift()],
      ['a push of nothing', (s) => s.nums.push()],
      ['an unshift of nothing', (s) => s.nums.unshift()],
      ['a splice that takes nothing out and puts nothing in', (s) => s.nums.splice(1, 0)],
      ['a splice past the end', (s) => s.nums.splice(7)],
      ['a fill with what is there', (s) => s.nums.fill(2, 1, 2)],
      ['a copy of a place onto itself', (s) => s.nums.copyWithin(0, 0)],
      ['NaN over NaN', (s) => (s.x = NaN)],
      ['a value over itself', (s) => (s.n = 0)],
    ]
    for (const [name, write] of cases) {
      it(`${name} tells no binding`, async () => {
        const s = make()
        const d = createDisposer()
        let runs = 0
        withTracking(d, s as object, () => {
          runs++
          void s.nums.length
          void s.items.length
          void s.empty.length
          void s.x
          void s.n
        })
        write(s)
        await tick()
        assert.equal(runs, 1)
        d.dispose()
      })
    }

    it('a method that does change the array tells', async () => {
      const s = make()
      const d = createDisposer()
      let seen = ''
      withTracking(d, s as object, () => {
        seen = s.nums.join()
      })
      s.nums.sort((a, b) => b - a)
      await tick()
      assert.equal(seen, '3,2,1')
      s.nums.reverse()
      await tick()
      assert.equal(seen, '1,2,3')
      s.nums.fill(0, 1)
      await tick()
      assert.equal(seen, '1,0,0')
      s.nums.copyWithin(1, 0, 1)
      await tick()
      assert.equal(seen, '1,1,0')
      d.dispose()
    })
  })

  describe(`a sort of the array of a store, with ${kind}`, () => {
    it('compares the values the store hands out', () => {
      const s = make()
      const pinned = s.items[2]
      s.items.sort((a, b) => (a === pinned ? -1 : b === pinned ? 1 : 0))
      assert.deepEqual(
        s.items.map((i) => i.id),
        [3, 1, 2],
      )
      assert.equal(s.items[0], pinned)
    })

    it('keeps the objects themselves in the array', () => {
      const s = make()
      const before = [...s.items]
      s.items.sort((a, b) => b.id - a.id)
      assert.deepEqual(
        s.items.map((i) => i.id),
        [3, 2, 1],
      )
      assert.equal(s.items[0], before[2])
      assert.equal(s.items.includes(before[0]), true)
      s.nums.sort((a, b) => b - a)
      assert.deepEqual([...s.nums], [3, 2, 1])
    })

    it('in a binding, is made again when what it compares by is written', async () => {
      const s = make()
      const d = createDisposer()
      let seen = ''
      withTracking(d, s as object, () => {
        seen = s.items
          .sort((a, b) => a.name.localeCompare(b.name))
          .map((i) => i.id)
          .join()
      })
      assert.equal(seen, '1,2,3')
      s.items[0].name = 'z'
      await tick()
      assert.equal(seen, '2,3,1')
      assert.equal(errors.length, 0)
      d.dispose()
    })
  })

  describe(`a binding that is told by what it writes, with ${kind}`, () => {
    it('is stopped, the error is reported, and the rest goes on', async () => {
      const s = make()
      const d = createDisposer()
      let runs = 0
      let other = 0
      withTracking(d, s as object, () => {
        runs++
        s.n = s.n + 1
      })
      withTracking(d, s as object, () => {
        other++
        void s.m
      })
      // A timer runs only when the microtasks have come to an end.
      await tick()
      assert.equal(runs, 101)
      assert.equal(errors.length, 1)
      assert.match(String(errors[0]), /ran 100 times in one update/)
      s.m = 1
      await tick()
      assert.equal(other, 2)
      assert.equal(runs, 101)
      d.dispose()
    })

    it('runs until what it writes stays as it is', async () => {
      const s = make()
      const d = createDisposer()
      let runs = 0
      withTracking(d, s as object, () => {
        runs++
        if (s.n < 5) s.n = s.n + 1
      })
      await tick()
      assert.equal(s.n, 5)
      assert.equal(runs, 6)
      assert.equal(errors.length, 0)
      d.dispose()
    })

    it('a getter that sorts the array it returns comes to rest', async () => {
      const s = make()
      s.nums.splice(0, 3, 3, 1, 2)
      const d = createDisposer()
      let runs = 0
      let seen = ''
      withTracking(d, s as object, () => {
        runs++
        seen = s.nums.sort().join()
      })
      await tick()
      assert.equal(seen, '1,2,3')
      assert.ok(runs <= 2, `ran ${runs} times`)
      s.nums.push(0)
      await tick()
      assert.equal(seen, '0,1,2,3')
      assert.ok(runs <= 5, `ran ${runs} times`)
      assert.equal(errors.length, 0)
      d.dispose()
    })

    it('two bindings that tell each other are both stopped', async () => {
      const s = make()
      const d = createDisposer()
      let a = 0
      let b = 0
      withTracking(d, s as object, () => {
        a++
        s.m = s.n + 1
      })
      withTracking(d, s as object, () => {
        b++
        s.n = s.m + 1
      })
      await tick()
      assert.ok(a <= 102 && b <= 102, `ran ${a} and ${b} times`)
      assert.ok(errors.length >= 1)
      d.dispose()
    })
  })

  describe(`a binding that takes itself away, with ${kind}`, () => {
    it('in its first run, does not run again', async () => {
      const s = make()
      const d = createDisposer()
      let runs = 0
      withTracking(d, s as object, () => {
        runs++
        void s.n
        d.dispose()
      })
      s.n = 1
      await tick()
      assert.equal(runs, 1)
    })

    it('in a later run, does not run again', async () => {
      const s = make()
      const d = createDisposer()
      let runs = 0
      withTracking(d, s as object, () => {
        runs++
        if (s.n === 1) d.dispose()
      })
      s.n = 1
      await tick()
      s.n = 2
      await tick()
      assert.equal(runs, 2)
    })
  })

  describe(`a binding that brings the page up to date while it runs, with ${kind}`, () => {
    it('is not run inside its own run, and follows what its last run read', async () => {
      const s = make()
      const d = createDisposer()
      const seen: string[] = []
      let once = false
      withTracking(d, s as object, () => {
        const n = s.n
        const name = n > 1 ? '' : s.user!.name
        if (n === 1 && !once) {
          once = true
          // It read `m` in the run before: it is told while it runs.
          s.m = 7
          flush()
        }
        seen.push(`${n}:${s.m}:${name}`)
      })
      assert.deepEqual(seen, ['0:0:u'])
      s.n = 1
      await tick()
      assert.equal(seen[seen.length - 1], '1:7:u')
      s.m = 8
      await tick()
      assert.equal(seen[seen.length - 1], '1:8:u')
      s.user!.name = 'v'
      await tick()
      assert.equal(seen[seen.length - 1], '1:8:v')
      s.n = 2
      await tick()
      assert.equal(seen[seen.length - 1], '2:8:')
      // It no longer reads the name.
      const runs = seen.length
      s.user!.name = 'w'
      await tick()
      assert.equal(seen.length, runs)
      s.m = 9
      await tick()
      assert.equal(seen[seen.length - 1], '2:9:')
      assert.equal(seen.length, runs + 1)
      assert.equal(errors.length, 0)
      d.dispose()
    })
  })

  describe(`a prop value that is built again when what it read changes, with ${kind}`, () => {
    it('tells its readers once it is built, where its first run threw while the page was updated', async () => {
      const s = make()
      const d = createDisposer()
      const value = trackedValue(d, s as object, () => {
        if (!s.n) throw new Error('not yet')
        return s.user!.name
      })
      const seen: unknown[] = []
      // The page is being updated: a reader that was told makes the binding.
      enqueue({
        run() {
          withTracking(d, s as object, () => {
            seen.push(value())
          })
        },
      })
      flush()
      assert.deepEqual(seen, [undefined])
      s.n = 1
      await tick()
      assert.deepEqual(seen, [undefined, 'u'])
      d.dispose()
    })
  })

  describe(`a search in an array that came inside an object, with ${kind}`, () => {
    it('finds the rows of the store', () => {
      const s = make()
      s.sel = { rows: s.items.filter((i) => i.id !== 2) }
      const first = s.items[0]
      const last = s.items[2]
      assert.equal(s.sel!.rows.includes(first), true)
      assert.equal(s.sel!.rows.indexOf(first), 0)
      assert.equal(s.sel!.rows.indexOf(last), 1)
      assert.equal(s.sel!.rows.lastIndexOf(last), 1)
      assert.equal(s.sel!.rows.includes(s.items[1]), false)
      assert.equal(s.sel!.rows.indexOf(s.items[1]), -1)
      // From a place on.
      assert.equal(s.sel!.rows.indexOf(first, 1), -1)
      assert.equal(s.sel!.rows.includes(last, 1), true)
      assert.equal(s.sel!.rows.lastIndexOf(last, 0), -1)
      s.sel = { rows: [s.items[1]] }
      assert.equal(s.sel!.rows.includes(s.items[1]), true)
      assert.equal(s.sel!.rows.indexOf(s.items[1]), 0)
    })
  })
}

for (const [kind, make] of Object.entries(kinds))
  describe(`a silent write of a store, with ${kind}`, () => {
    it('runs no binding, and a write to the object that came runs it', async () => {
      const s = make()
      const d = createDisposer()
      let seen = ''
      let runs = 0
      withTracking(d, s as object, () => {
        runs++
        seen = s.user ? s.user.name : '-'
      })
      s.silent(() => {
        s.user = { name: 'b', more: { city: 'Y' } }
      })
      await tick()
      assert.equal(runs, 1)
      assert.equal(seen, 'u')
      s.user!.name = 'c'
      await tick()
      assert.equal(seen, 'c')
      s.user!.name = 'd'
      await tick()
      assert.equal(seen, 'd')
      d.dispose()
    })

    it('of a plain value leaves a binding as it is until that value is written', async () => {
      const s = make()
      const d = createDisposer()
      let seen = -1
      let runs = 0
      withTracking(d, s as object, () => {
        runs++
        seen = s.n
      })
      s.silent(() => {
        s.n = 5
      })
      s.m = 1
      await tick()
      assert.equal(runs, 1)
      s.n = 6
      await tick()
      assert.equal(seen, 6)
      d.dispose()
    })

    it('a handler hears of what is written to an object that came silently', async () => {
      const s = make()
      const calls: string[] = []
      const off = s.observe('user', (value) => calls.push(value ? value.more.city : '-'))
      s.silent(() => {
        s.user = { name: 'b', more: { city: 'Y' } }
      })
      await tick()
      assert.deepEqual(calls, [])
      s.user!.more.city = 'Z'
      await tick()
      assert.deepEqual(calls, ['Z'])
      off()
    })

    it('a handler hears of what is written to a row that came silently', async () => {
      const s = make()
      let calls = 0
      const off = s.observe('items', () => calls++)
      s.silent(() => {
        s.items.push({ id: 4, name: 'd' })
      })
      await tick()
      assert.equal(calls, 0)
      s.items[3].name = 'D'
      await tick()
      assert.equal(calls, 1)
      off()
    })

    it('a list follows the array that came silently, and its rows', async () => {
      const s = make()
      const told: [string, any[] | undefined][] = []
      const off = s.observe(
        'items',
        (value: Row[], changes) => told.push([value.map((i) => i.name).join(), changes]),
        GEA_ROW_LIST,
      )
      s.silent(() => {
        s.items = [{ id: 7, name: 'x' }]
      })
      await tick()
      assert.deepEqual(told, [])
      s.items[0].name = 'y'
      await tick()
      assert.equal(told.length, 1)
      assert.equal(told[0][0], 'y')
      s.items.push({ id: 8, name: 'z' })
      await tick()
      assert.equal(told[1][0], 'y,z')
      off()
    })

    it('a list that shows other rows than the array has compares when it is told next', async () => {
      const s = make()
      const told: (any[] | undefined)[] = []
      const off = s.observe('items', (_value: Row[], changes) => told.push(changes), GEA_ROW_LIST)
      s.silent(() => {
        s.items.push({ id: 4, name: 'd' })
      })
      s.items[3].name = 'D'
      await tick()
      assert.equal(told.length, 1)
      // The row that came silently is not a row the list shows: no note can say where it went in.
      assert.equal(told[0]![0].type, 'reorder')
      s.items.push({ id: 5, name: 'e' })
      await tick()
      assert.equal(told[1]![0].type, 'append')
      off()
    })
  })
