import assert from 'node:assert/strict'
import { afterEach, beforeEach, describe, it } from 'node:test'
import { KINDS, openPage } from '../helpers/live-page'

// A template that writes to what it reads, a store that writes silently, and
// a search in an array that came inside an object: what a page shows then.

const row = (id: number, n = id) => ({ id, n, name: `n${id}` })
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

const sorting = (Base: any) =>
  class extends Base {
    get sorted() {
      return this.items.sort((a: any, b: any) => a.n - b.n)
    }
  }

for (const kind of KINDS) {
  describe(`a template that writes to what it reads, with ${kind}`, () => {
    it('a list over a getter that sorts the array it returns', async () => {
      const page = await openPage(
        kind,
        { jsx: `<ul>{store.sorted.map((i) => <li key={i.id}>{i.n}</li>)}</ul>` },
        { store: { state: () => ({ items: [row(1, 2), row(2, 1)] }), members: sorting } },
      )
      try {
        await tick()
        assert.equal(page.root.textContent, '12')
        page.stores.store.items.push(row(3, 0))
        await tick()
        assert.equal(page.root.textContent, '012')
        page.stores.store.items[0].n = 5
        await tick()
        assert.equal(page.root.textContent, '125')
        await page.sameAsFresh('a row written to')
        assert.deepEqual(errors, [])
      } finally {
        page.close()
      }
    })

    it('a text that sorts the array it shows', async () => {
      const page = await openPage(
        kind,
        { jsx: `<p>{store.items.sort((a, b) => a.n - b.n).map((i) => i.n).join()}</p>` },
        { store: { state: () => ({ items: [row(1, 2), row(2, 1)] }) } },
      )
      try {
        await tick()
        assert.equal(page.root.textContent, '1,2')
        page.stores.store.items.push(row(3, 0))
        await tick()
        assert.equal(page.root.textContent, '0,1,2')
        await page.sameAsFresh('a row came in')
        assert.deepEqual(errors, [])
      } finally {
        page.close()
      }
    })

    it('a text that counts how often it was shown is stopped, and the page goes on', async () => {
      const page = await openPage(
        kind,
        { jsx: `<p><b>{store.shown++}</b><i>{store.n}</i></p>` },
        { store: { state: () => ({ shown: 0, n: 1 }) } },
      )
      try {
        // A timer runs only when the page has come to rest.
        await tick()
        assert.equal(errors.length, 1)
        assert.match(String(errors[0]), /ran 100 times in one update/)
        page.stores.store.n = 2
        await tick()
        assert.equal(page.root.querySelector('i')!.textContent, '2')
        assert.equal(errors.length, 1)
      } finally {
        page.close()
      }
    })
  })

  describe(`a search in an array that came inside an object, with ${kind}`, () => {
    it('finds the rows of a list', async () => {
      const page = await openPage(
        kind,
        {
          jsx: `<ul>{store.items.map((i) => <li key={i.id} class={{ on: store.sel.rows.includes(i) }}>{store.sel.rows.indexOf(i)}</li>)}</ul>`,
        },
        { store: { state: () => ({ items: [row(1), row(2), row(3)], sel: { rows: [] as any[] } }) } },
      )
      try {
        const store = page.stores.store
        store.sel = { rows: store.items.filter((i: any) => i.id !== 2) }
        await page.flush()
        assert.equal(page.root.textContent, '0-11')
        assert.equal(page.root.querySelectorAll('.on').length, 2)
        await page.sameAsFresh('a filter of the rows')
        store.sel = { rows: [store.items[1]] }
        await page.flush()
        assert.equal(page.root.textContent, '-10-1')
        await page.sameAsFresh('one row')
        store.sel.rows.push(store.items[2])
        await page.flush()
        assert.equal(page.root.textContent, '-101')
        await page.sameAsFresh('a row pushed')
      } finally {
        page.close()
      }
    })
  })
}

for (const kind of KINDS)
  describe(`a store that writes silently, with ${kind}`, () => {
    const state = () => ({ user: { name: 'u' }, items: [row(1), row(2), row(3)], n: 1 })
    const jsx = `<div><p>{store.user.name}</p><b>{store.n}</b><ul>{store.items.map((i) => <li key={i.id}>{i.name}</li>)}</ul></div>`

    it('shows nothing of what was written, and everything that is written after', async () => {
      const page = await openPage(kind, { jsx }, { store: { state } })
      try {
        const store = page.stores.store
        const first = page.shape()
        store.silent(() => {
          store.user = { name: 'b' }
          store.items = [row(7), row(8)]
          store.n = 5
        })
        await page.flush()
        assert.equal(page.shape(), first)
        store.user.name = 'c'
        store.items[0].name = 'y'
        store.n = 6
        await page.flush()
        await page.sameAsFresh('writes to what came silently')
        store.items.push(row(9))
        await page.flush()
        await page.sameAsFresh('a row comes in')
      } finally {
        page.close()
      }
    })

    it('a row that came silently is shown when it is written to', async () => {
      const page = await openPage(kind, { jsx }, { store: { state } })
      try {
        const store = page.stores.store
        const first = page.shape()
        store.silent(() => store.items.push(row(4)))
        await page.flush()
        assert.equal(page.shape(), first)
        store.items[3].name = 'D'
        await page.flush()
        await page.sameAsFresh('the row written to')
      } finally {
        page.close()
      }
    })

    it('rows put in another order silently are in that order when the list is told next', async () => {
      const page = await openPage(kind, { jsx }, { store: { state } })
      try {
        const store = page.stores.store
        const first = page.shape()
        store.silent(() => {
          const [held] = store.items.splice(0, 1)
          store.items.splice(2, 0, held)
        })
        await page.flush()
        assert.equal(page.shape(), first)
        store.items[0].name = 'X'
        await page.flush()
        await page.sameAsFresh('a row written to')
        store.items.pop()
        await page.flush()
        await page.sameAsFresh('a row goes out')
      } finally {
        page.close()
      }
    })

    it('a plain value written silently stays as the page has it until it is written again', async () => {
      const page = await openPage(kind, { jsx }, { store: { state } })
      try {
        const store = page.stores.store
        store.silent(() => (store.n = 5))
        store.user.name = 'v'
        await page.flush()
        assert.equal(page.root.querySelector('b')!.textContent, '1')
        assert.equal(page.root.querySelector('p')!.textContent, 'v')
        store.n = 6
        await page.flush()
        await page.sameAsFresh('the value written again')
      } finally {
        page.close()
      }
    })
  })
