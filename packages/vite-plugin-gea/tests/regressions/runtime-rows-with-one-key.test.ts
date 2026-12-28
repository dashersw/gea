import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { KINDS, openPage, type AppSource } from '../helpers/live-page'

// Two rows of a list can have one key: the same object stands in the array
// twice, or two objects carry one id. Each is a row of the page all the same,
// and stays one through every change of the array.

const state = () => ({
  items: [
    { id: 1, name: 'a' },
    { id: 2, name: 'b' },
    { id: 3, name: 'c' },
  ],
})

const lists: [name: string, source: AppSource][] = [
  ['plain rows', { jsx: `<ul>{store.items.map((i) => <li key={i.id}>{i.name}</li>)}</ul>` }],
  ['rows beside another node', { jsx: `<ul><li>head</li>{store.items.map((i) => <li key={i.id}>{i.name}</li>)}</ul>` }],
  ['rows that show their place', { jsx: `<ul>{store.items.map((i, n) => <li key={i.id}>{n}:{i.name}</li>)}</ul>` }],
  [
    'rows that are components',
    {
      pre: `class Row extends Component { template({ item }: any) { return <li>{item.name}</li> } }`,
      jsx: `<ul>{store.items.map((i) => <Row key={i.id} item={i} />)}</ul>`,
    },
  ],
  ['rows without a key', { jsx: `<ul>{store.items.map((i) => <li>{i.name}</li>)}</ul>` }],
]

type Step = [name: string, run: (store: any) => void]

const steps: Step[] = [
  ['the same object twice', (s) => s.items.push(s.items[0])],
  ['a write to it', (s) => (s.items[0].name = 'A')],
  ['another row comes', (s) => s.items.push({ id: 4, name: 'd' })],
  ['the order is turned round', (s) => s.items.reverse()],
  ['one of the two goes', (s) => s.items.splice(s.items.indexOf(s.items[1]), 1)],
  ['two objects with one id', (s) => s.items.unshift({ id: 2, name: 'B' })],
  ['a write to the second of them', (s) => (s.items.find((i: any) => i.name === 'b').name = 'bb')],
  ['a row between them', (s) => s.items.splice(1, 0, { id: 9, name: 'x' })],
  ['the array is replaced by one with the pair', (s) => (s.items = [s.items[0], { id: 2, name: 'again' }, s.items[2]])],
  ['sorted', (s) => s.items.sort((a: any, b: any) => (a.name < b.name ? 1 : -1))],
  ['the first of the pair goes', (s) => s.items.shift()],
  ['all the same object', (s) => (s.items = [s.items[0], s.items[0], s.items[0]])],
  ['and one more row', (s) => s.items.splice(1, 0, { id: 7, name: 'n' })],
  ['none', (s) => (s.items = [])],
]

for (const kind of KINDS) {
  describe(`rows with one key, with ${kind}`, () => {
    for (const [name, source] of lists) {
      it(name, async () => {
        const page = await openPage(kind, source, { store: { state } })
        try {
          for (const [label, run] of steps) {
            run(page.stores.store)
            await page.flush()
            await page.sameAsFresh(label)
          }
          assert.equal(page.root.querySelectorAll('li').length, name === 'rows beside another node' ? 1 : 0)
        } finally {
          page.close()
        }
      })
    }
  })
}
