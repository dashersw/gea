import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { KINDS, openPage, type AppSource } from '../helpers/live-page'

// Rows that take no mark, a frozen or a sealed object, and rows that show
// whether they are the one a field of the store names. Each is compared
// with a first render after every change.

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
  [
    'rows with a class the store chooses',
    { jsx: `<ul>{store.items.map((i) => <li key={i.id} class={{ on: store.sel === i.id }}>{i.name}</li>)}</ul>` },
  ],
  [
    'component rows with a class the store chooses',
    {
      pre: `class Row extends Component { template({ item, on }: any) { return <li class={{ on }}>{item.name}</li> } }`,
      jsx: `<ul>{store.items.map((i) => <Row key={i.id} item={i} on={store.sel === i.id} />)}</ul>`,
    },
  ],
  [
    'component rows that read the store for their class',
    {
      pre: `class Row extends Component { template({ item }: any) { return <li class={{ on: store.sel === item.id }}>{item.name}</li> } }`,
      jsx: `<ul>{store.items.map((i) => <Row key={i.id} item={i} />)}</ul>`,
    },
  ],
]

const state = () => ({
  sel: 2,
  items: [Object.freeze({ id: 1, name: 'a' }), Object.seal({ id: 2, name: 'b' }), { id: 3, name: 'c' }],
})

type Step = [name: string, run: (store: any) => void]

const steps: Step[] = [
  ['a sealed row is written to', (s) => (s.items[1].name = 'B')],
  ['a frozen row gives way to another of its id', (s) => (s.items[0] = Object.freeze({ id: 1, name: 'A' }))],
  ['another row is chosen', (s) => (s.sel = 3)],
  ['a frozen row comes', (s) => s.items.push(Object.freeze({ id: 4, name: 'd' }))],
  ['the order is turned round', (s) => s.items.reverse()],
  ['the chosen row goes', (s) => s.items.splice(1, 1)],
  ['a row with the chosen id comes back', (s) => s.items.unshift({ id: 3, name: 'again' })],
  ['none is chosen', (s) => (s.sel = null)],
  [
    'a frozen array of frozen rows',
    (s) => (s.items = Object.freeze([Object.freeze({ id: 9, name: 'z' }), s.items[0]])),
  ],
  ['the frozen row is chosen', (s) => (s.sel = 9)],
  [
    'a sealed row, written to twice and chosen',
    (s) => {
      s.items = [Object.seal({ id: 5, name: 'e' }), ...s.items]
      s.items[0].name = 'E'
      s.items[0].name = 'EE'
      s.sel = 5
    },
  ],
]

for (const kind of KINDS) {
  describe(`rows that take no mark and rows the store chooses, with ${kind}`, () => {
    for (const [name, source] of lists) {
      it(name, async () => {
        const page = await openPage(kind, source, { store: { state } })
        try {
          for (const [label, run] of steps) {
            run(page.stores.store)
            await page.flush()
            await page.sameAsFresh(label)
          }
          assert.ok(page.root.querySelectorAll('li').length >= 3)
        } finally {
          page.close()
        }
      })
    }
  })
}
