import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { KINDS, openPage, type AppSource } from '../helpers/live-page'

// A list is told once of everything written since it was last told. Each
// case here writes to an array, or to its rows, more than once before the
// page is brought up to date, in every way a list is compiled, and compares
// the page with a first render of the state that results.

const row = (id: number) => ({ id, name: `n${id}` })
const state = () => ({
  items: [1, 2, 3, 4].map(row),
  other: [8].map(row),
  ui: { items: [1, 2, 3, 4].map(row) },
})
const li = `<li key={i.id}>{i.name}</li>`

type Shape = [name: string, source: AppSource, rows: (store: any) => any[]]

const shapes: Shape[] = [
  ['a list alone in its parent', { jsx: `<ul>{store.items.map((i) => ${li})}</ul>` }, (s) => s.items],
  ['a list after a sibling', { jsx: `<ul><hr />{store.items.map((i) => ${li})}</ul>` }, (s) => s.items],
  [
    'a list that shows the place of each row',
    { jsx: `<ul>{store.items.map((i, n) => <li key={i.id}>{n}:{i.name}</li>)}</ul>` },
    (s) => s.items,
  ],
  ['a list of an array inside an object', { jsx: `<ul>{store.ui.items.map((i) => ${li})}</ul>` }, (s) => s.ui.items],
  [
    'a list whose rows have a class and two texts',
    {
      jsx: `<ul>{store.items.map((i) => <li key={i.id} class={{ long: i.name.length > 1 }}><b>{i.name}</b><i>{i.id}</i></li>)}</ul>`,
    },
    (s) => s.items,
  ],
  [
    'a list whose row is made by statements',
    {
      jsx: `<ul>{store.items.map((i) => { const label = i.name + '!'; return <li key={i.id}>{label}</li> })}</ul>`,
    },
    (s) => s.items,
  ],
  [
    'a list of rows that are components',
    {
      pre: `class Row extends Component { template({ item }: any) { return <li>{item.name}</li> } }`,
      jsx: `<ul>{store.items.map((i) => <Row key={i.id} item={i} />)}</ul>`,
    },
    (s) => s.items,
  ],
  [
    'a list over a prop of a component',
    {
      pre: `class Col extends Component { template({ items }: any) { return <ul>{items.map((i: any) => ${li})}</ul> } }`,
      jsx: `<div><Col items={store.items} /></div>`,
    },
    (s) => s.items,
  ],
  ['a list over a copy of the array', { jsx: `<ul>{store.items.slice().map((i) => ${li})}</ul>` }, (s) => s.items],
  [
    'a list over a filter of the array',
    { jsx: `<ul>{store.items.filter((i) => i.id !== 3).map((i) => ${li})}</ul>` },
    (s) => s.items,
  ],
]

const writes: [name: string, write: (rows: any[]) => void][] = [
  [
    'the first row and the last go out',
    (a) => {
      a.shift()
      a.pop()
    },
  ],
  [
    'two rows go out, each counted from the array as it then is',
    (a) => {
      a.splice(0, 1)
      a.splice(1, 1)
    },
  ],
  [
    'three rows go out one by one',
    (a) => {
      a.splice(2, 1)
      a.splice(0, 1)
      a.pop()
    },
  ],
  [
    'a row goes out, is written to, and comes back at the end',
    (a) => {
      const r = a.shift()
      r.name = 'X'
      a.push(r)
    },
  ],
  [
    'a row goes out, is written to, and comes back at the start',
    (a) => {
      const r = a.pop()
      r.name = 'X'
      a.unshift(r)
    },
  ],
  [
    'a row goes out, is written to, and comes back in the middle',
    (a) => {
      const [r] = a.splice(1, 1)
      r.name = 'X'
      a.splice(2, 0, r)
    },
  ],
  [
    'two rows change places, and one is written to while it is out',
    (a) => {
      const t = a[0]
      a[0] = a[1]
      t.name = 'X'
      a[1] = t
    },
  ],
  [
    'a row is written to, then changes places with another',
    (a) => {
      a[0].name = 'X'
      const t = a[0]
      a[0] = a[3]
      a[3] = t
    },
  ],
  [
    'two rows change places, then one is written to',
    (a) => {
      const t = a[0]
      a[0] = a[3]
      a[3] = t
      a[0].name = 'X'
    },
  ],
  [
    'a row goes out, then its key changes',
    (a) => {
      const [gone] = a.splice(1, 1)
      gone.id = 99
    },
  ],
  [
    'the key of a row changes, then another row goes out',
    (a) => {
      a[2].id = 77
      a.splice(0, 1)
    },
  ],
  [
    'a row is written to, then another goes out',
    (a) => {
      a[3].name = 'X'
      a.splice(1, 1)
    },
  ],
  [
    'a row goes out, then another is written to',
    (a) => {
      a.splice(1, 1)
      a[2].name = 'X'
    },
  ],
  [
    'a row comes in, then is written to',
    (a) => {
      a.push(row(9))
      a[4].name = 'X'
    },
  ],
  [
    'a row comes in and another goes out',
    (a) => {
      a.push(row(9))
      a.shift()
    },
  ],
  [
    'a row goes out and another comes in',
    (a) => {
      a.shift()
      a.push(row(9))
    },
  ],
  [
    'the order is turned round, then a row goes out',
    (a) => {
      a.reverse()
      a.pop()
    },
  ],
  [
    'the rows are sorted, then one is written to',
    (a) => {
      a.sort((x, y) => y.id - x.id)
      a[0].name = 'X'
    },
  ],
  [
    'the array is cut short, then a row comes in',
    (a) => {
      a.length = 2
      a.push(row(9))
    },
  ],
  [
    'another object takes a place, then a row goes out',
    (a) => {
      a[1] = { id: 2, name: 'new' }
      a.shift()
    },
  ],
  [
    'every row goes out, then two come in',
    (a) => {
      a.splice(0, a.length)
      a.push(row(8), row(9))
    },
  ],
  [
    'a row goes out and comes back twice, written to the second time',
    (a) => {
      let r = a.shift()
      a.push(r)
      r = a.shift()
      r.name = 'X'
      a.push(r)
    },
  ],
  [
    'two rows come in one by one, then the first row goes out',
    (a) => {
      a.push(row(8))
      a.push(row(9))
      a.shift()
    },
  ],
]

// A row that goes from one list to another, written to in the same turn.
const lists: [name: string, source: AppSource][] = [
  [
    'two lists in one template',
    {
      jsx: `<div><ul>{store.items.map((i) => ${li})}</ul><ol>{store.other.map((i) => ${li})}</ol></div>`,
    },
  ],
  [
    'two components that each list a prop',
    {
      pre: `class Col extends Component { template({ items }: any) { return <ul>{items.map((i: any) => ${li})}</ul> } }`,
      jsx: `<div><Col items={store.items} /><Col items={store.other} /></div>`,
    },
  ],
  [
    'two components whose rows are components',
    {
      pre: `class Row extends Component { template({ item }: any) { return <li>{item.name}</li> } }
class Col extends Component { template({ items }: any) { return <ul>{items.map((i: any) => <Row key={i.id} item={i} />)}</ul> } }`,
      jsx: `<div><Col items={store.items} /><Col items={store.other} /></div>`,
    },
  ],
]

const moves: [name: string, move: (store: any) => void][] = [
  [
    'written to, then moved',
    (s) => {
      const r = s.items[0]
      r.name = 'X'
      s.items.splice(0, 1)
      s.other.push(r)
    },
  ],
  [
    'written to while in neither list',
    (s) => {
      const r = s.items[0]
      s.items.splice(0, 1)
      r.name = 'X'
      s.other.push(r)
    },
  ],
  [
    'moved, then written to',
    (s) => {
      const r = s.items[0]
      s.items.splice(0, 1)
      s.other.push(r)
      r.name = 'X'
    },
  ],
  [
    'moved by two new arrays, then written to',
    (s) => {
      const r = s.items[0]
      s.items = s.items.filter((i: any) => i !== r)
      s.other = [r, ...s.other]
      r.name = 'X'
    },
  ],
  [
    'written to, then moved by two new arrays',
    (s) => {
      const r = s.items[0]
      r.name = 'X'
      s.items = s.items.filter((i: any) => i !== r)
      s.other = [...s.other, r]
    },
  ],
  [
    'moved there and back, written to on the way',
    (s) => {
      const r = s.items[1]
      s.items.splice(1, 1)
      s.other.push(r)
      r.name = 'X'
      s.other.pop()
      s.items.unshift(r)
    },
  ],
]

for (const kind of KINDS) {
  describe(`several writes to a list in one turn, with ${kind}`, () => {
    for (const [shape, source, rows] of shapes) {
      for (const [name, write] of writes) {
        it(`${shape}: ${name}`, async () => {
          const page = await openPage(kind, source, { store: { state } })
          try {
            write(rows(page.stores.store))
            await page.flush()
            await page.sameAsFresh(name)
            // The list is still in step with the array for what comes next.
            const list = rows(page.stores.store)
            list.push(row(50))
            if (list.length > 1) list[0].name = 'Y'
            await page.flush()
            await page.sameAsFresh(`${name}, then a row comes in`)
            list.splice(0, 1)
            await page.flush()
            await page.sameAsFresh(`${name}, then a row goes out`)
          } finally {
            page.close()
          }
        })
      }
    }
  })

  describe(`a row that goes to another list in one turn, with ${kind}`, () => {
    for (const [shape, source] of lists) {
      for (const [name, move] of moves) {
        it(`${shape}: ${name}`, async () => {
          const page = await openPage(kind, source, { store: { state } })
          try {
            move(page.stores.store)
            await page.flush()
            await page.sameAsFresh(name)
            assert.ok(page.shape().includes('X'), 'the row shows what was written to it')
          } finally {
            page.close()
          }
        })
      }
    }
  })
}
