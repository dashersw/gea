import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { waiting } from '../../../gea/src/runtime/keyed-list/field-rows'
import { KINDS, openPage, type AppSource } from '../helpers/live-page'

// A list of elements follows each object it shows. An object has a record
// from when a store first hands it out, and most rows are never handed out:
// the list waits for those, and is given to the record when it is made,
// wherever the object is reached from. Nothing waits for an object that no
// row shows.

const state = () => {
  const a = { id: 1, name: 'a' }
  const b = { id: 2, name: 'b' }
  const c = { id: 3, name: 'c' }
  return { items: [a, b, c], more: [b, c], picked: c as { id: number; name: string } | null }
}

const source: AppSource = {
  jsx: `<div>
    <ul>{store.items.map((i) => <li key={i.id}>{i.name}</li>)}</ul>
    <ol>{store.more.map((i) => <li key={i.id}>{i.name}</li>)}</ol>
    <p>{store.picked ? store.picked.name : 'none'}</p>
  </div>`,
}

type Step = [name: string, run: (store: any) => void]

const steps: Step[] = [
  ['a row no store handed out is written through the array', (s) => (s.items[0].name = 'A')],
  ['a row two lists show is written through one of them', (s) => (s.more[0].name = 'B')],
  [
    'an object the application made is put in the array and in a field',
    (s) => {
      const d = { id: 4, name: 'd' }
      s.items.push(d)
      s.picked = d
    },
  ],
  ['and written through the field', (s) => (s.picked.name = 'D')],
  [
    'the same object twice',
    (s) => {
      const e = { id: 5, name: 'e' }
      s.items = [e, e, s.items[0]]
    },
  ],
  ['one of the two goes', (s) => s.items.splice(1, 1)],
  ['a write to the one that stays', (s) => (s.items[0].name = 'E')],
  ['a row goes', (s) => s.items.pop()],
  ['and its object is written through the other list', (s) => (s.more[1].name = 'C')],
  ['the array is replaced by new objects', (s) => (s.items = [{ id: 7, name: 'x' }, { id: 8, name: 'y' }, s.more[0]])],
  ['one of them is written', (s) => (s.items[1].name = 'Y')],
  ['the key of one is written', (s) => (s.items[0].id = 70)],
  ['and its name', (s) => (s.items[0].name = 'X')],
  ['two rows change places', (s) => ([s.items[0], s.items[2]] = [s.items[2], s.items[0]])],
  ['a row is put anew with its key', (s) => (s.items[1] = { id: 8, name: 'again' })],
  ['and written', (s) => (s.items[1].name = 'again!')],
  [
    'none',
    (s) => {
      s.items = []
      s.more = []
      s.picked = null
    },
  ],
]

for (const kind of KINDS) {
  describe(`rows that wait for the record of their object, with ${kind}`, () => {
    it('are told of a write wherever the object is reached from', async () => {
      const page = await openPage(kind, source, { store: { state } })
      try {
        assert.ok(waiting.size > 0, 'the lists wait for the objects no store handed out')
        for (const [label, run] of steps) {
          run(page.stores.store)
          await page.flush()
          await page.sameAsFresh(label)
        }
        assert.equal(waiting.size, 0, 'nothing waits for an object that no row shows')
      } finally {
        page.close()
      }
      assert.equal(waiting.size, 0, 'nothing waits when the page is gone')
    })

    it('lets go of every object when the page goes', async () => {
      const page = await openPage(kind, source, { store: { state } })
      assert.ok(waiting.size > 0)
      page.close()
      assert.equal(waiting.size, 0)
    })
  })
}
