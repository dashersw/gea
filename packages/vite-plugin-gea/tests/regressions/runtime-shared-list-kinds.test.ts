import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { transformFile } from '../../src/closure-codegen/transform.ts'
import { KINDS, openPage, type AppSource } from '../helpers/live-page'

// A list of one field of a store is shown by one of the list functions of
// the runtime, which every such list of a page shares. Which one depends on
// the rows: rows found by one field of theirs, rows that each follow their
// object, with or without their position, and any other row. Each kind is
// taken through the same changes here, and after each the page must equal a
// first render of the same state.

const Row = `class Row extends Component { template({ item, n }) { return <li>{n}:{item.name}</li> } }`
const Tag = `class Tag extends Component { template({ item }) { return <b>{item.name}</b> } }`
const fields = (count: number) => Array.from({ length: count }, (_, k) => `{i.f${k}}`).join('')

interface Kind extends AppSource {
  /** The list function of the runtime that shows the list. */
  by: string
  /** What else the compiled page calls for the list, or must not call. */
  also?: RegExp
  never?: RegExp
}

const kinds: Record<string, Kind> = {
  'component rows': {
    pre: Row,
    jsx: `<ul>{store.items.map((i) => <Row key={i.id} item={i} n="-" />)}</ul>`,
    by: 'itemRows',
    never: /rowIndexe[ds]\(/,
  },
  'component rows that show their position': {
    pre: Row,
    jsx: `<ul>{store.items.map((i, n) => <Row key={i.id} item={i} n={n} />)}</ul>`,
    by: 'itemRows',
    // The rows that come go in together: a component can hold any element.
    also: /rowIndexed\(__ki_L0\), d, 0, rowIndexes\(\), rowsTogether\)/,
  },
  'component rows that show their position, with onItemSync': {
    pre: Row,
    own: `onItemSync(id, index) { globalThis.__synced = (globalThis.__synced || 0) + 1 }`,
    jsx: `<ul>{store.items.map((i, n) => <Row key={i.id} item={i} n={n} />)}</ul>`,
    by: 'itemRows',
    also: /rowIndexes\(listSync\(/,
  },
  'element rows with a component and their position': {
    pre: Tag,
    jsx: `<ul>{store.items.map((i, n) => <li key={i.id}>{n}:<Tag item={i} /></li>)}</ul>`,
    by: 'itemRows',
    also: /rowIndexed\(/,
  },
  'element rows with a component and a handler that reads the row': {
    pre: Tag,
    jsx: `<ul>{store.items.map((i) => <li key={i.id} click={() => store.pick(i)}><Tag item={i} /></li>)}</ul>`,
    by: 'itemRows',
    also: /itemRows\([^;]*, d, true, 0, rowsTogether\)/,
  },
  'element rows found by one field': {
    jsx: `<ul>{store.items.map((i) => <li key={i.id}>{i.name}</li>)}</ul>`,
    by: 'fieldRows',
  },
  'element rows found by one field, with a handler that reads the row': {
    jsx: `<ul>{store.items.map((i) => <li key={i.id} click={() => store.pick(i)}>{i.name}</li>)}</ul>`,
    by: 'fieldRows',
  },
  'element rows found by one field, with a class the store decides': {
    jsx: `<ul>{store.items.map((i) => <li key={i.id} class={store.sel === i.id ? 'on' : ''}>{i.name}</li>)}</ul>`,
    by: 'fieldRows',
    also: /__m => __byKey_\w+ = __m\)/,
  },
  'element rows that show thirty fields': {
    jsx: `<ul>{store.items.map((i) => <li key={i.id}>{i.name}${fields(29)}</li>)}</ul>`,
    by: 'fieldRows',
  },
  'element rows that show more fields than a list by one field has bits for': {
    jsx: `<ul>{store.items.map((i) => <li key={i.id}>{i.name}${fields(30)}</li>)}</ul>`,
    by: 'keyedListSimple',
    never: /\b(?:fieldRows|itemRows|storeRows)\(/,
  },
}

const source = (kind: Kind) => `import { Component } from '@geajs/core'
import store from './store'
${kind.pre ?? ''}
export default class App extends Component {
  ${kind.own ?? ''}
  template() {
    return ${kind.jsx}
  }
}`

interface Item {
  id: number
  name: string
  [field: string]: unknown
}

const item = (id: number, name: string): Item => {
  const row: Item = { id, name }
  for (let k = 0; k < 30; k++) row['f' + k] = ''
  return row
}

const state = () => ({
  sel: 2,
  picked: 0,
  items: [item(1, 'a'), item(2, 'b'), item(3, 'c')],
})

const members = (Base: any) =>
  class extends Base {
    pick(row: Item) {
      this.picked = row.id
    }
  }

type Step = [label: string, change: (store: any, root: Element) => void, names: string]

const steps: Step[] = [
  ['a row is added', (s) => s.items.push(item(4, 'd')), 'a,b,c,d'],
  ['a field of a row is written', (s) => (s.items[1].name = 'B'), 'a,B,c,d'],
  ['the last field a row shows is written', (s) => (s.items[0].f28 = '!'), 'a!,B,c,d'],
  ['a field past the thirtieth is written', (s) => (s.items[0].f29 = '?'), 'a!?,B,c,d'],
  ['both are taken back', (s) => (s.items[0].f28 = s.items[0].f29 = ''), 'a,B,c,d'],
  ['the order is turned around', (s) => s.items.reverse(), 'd,c,B,a'],
  ['a row in the middle is taken out', (s) => s.items.splice(1, 1), 'd,B,a'],
  ['a row is put in front', (s) => s.items.unshift(item(5, 'e')), 'e,d,B,a'],
  [
    'two rows change places',
    (s) => {
      const [first, , third] = s.items
      s.items[0] = third
      s.items[2] = first
    },
    'B,d,e,a',
  ],
  ['what the store compares the rows with changes', (s) => (s.sel = 4), 'B,d,e,a'],
  [
    'the row a handler reads is the row that was clicked',
    (_s, root) => (root.querySelector('ul')!.children[2] as HTMLElement).click(),
    'B,d,e,a',
  ],
  [
    'the array is replaced, with rows that stay',
    (s) => {
      const [b, d] = s.items
      s.items = [d, item(6, 'f'), b]
    },
    'd,f,B',
  ],
  ['a second row with a key that is there', (s) => s.items.push(item(6, 'F')), 'd,f,B,F'],
  ['the first of the two is written', (s) => (s.items[1].name = 'ff'), 'd,ff,B,F'],
  ['the first of the two is taken out', (s) => s.items.splice(1, 1), 'd,B,F'],
  ['the list is emptied', (s) => (s.items = []), ''],
  ['the list is filled again', (s) => s.items.push(item(7, 'g'), item(8, 'h')), 'g,h'],
  ['a row is written after that', (s) => (s.items[1].name = 'H'), 'g,H'],
  ['the last row is taken out', (s) => s.items.pop(), 'g'],
]

const STRUCTURAL = /added|turned around|taken out|put in front|change places|replaced|second row|emptied|filled again/

for (const [name, kind] of Object.entries(kinds)) {
  const positions = /\(i, n\)/.test(kind.jsx)
  // The marks of the two fields the steps write to, where the rows show them.
  const marks = /more fields/.test(name) ? '!?' : /thirty/.test(name) ? '!' : ''

  it(`${name}: shown by ${kind.by}`, () => {
    const { code } = transformFile(source(kind), 'App.tsx')
    const flat = code.replace(/\s+/g, ' ')
    assert.match(flat, new RegExp(`\\b${kind.by}\\(`))
    assert.doesNotMatch(flat, /__kl_/, 'nothing of the list is written out in place')
    if (kind.also) assert.match(flat, kind.also)
    if (kind.never) assert.doesNotMatch(flat, kind.never)
  })

  for (const storeKind of KINDS) {
    describe(`${name} on ${storeKind}`, () => {
      it('stays the same as a first render through every change', async () => {
        ;(globalThis as any).__synced = 0
        const page = await openPage(storeKind, kind, { store: { state, members } })
        const { store } = page.stores
        // What a row shows of its item: its name and, in the kinds that show them, the other fields.
        const shown = () =>
          Array.from(page.root.querySelector('ul')!.children)
            .map((row) => row.textContent!.replace(/^(?:-|\d+):/, ''))
            .join()
        const numbers = () =>
          Array.from(page.root.querySelector('ul')!.children)
            .map((row) => row.textContent!.split(':')[0])
            .join()
        try {
          assert.equal(shown(), 'a,b,c', 'first render')
          for (const [label, change, names] of steps) {
            const before = (globalThis as any).__synced
            change(store, page.root)
            await page.flush()
            assert.equal(
              shown(),
              names.replace(/[!?]/g, (mark) => (marks.includes(mark) ? mark : '')),
              label,
            )
            if (positions)
              assert.equal(
                numbers(),
                Array.from({ length: store.items.length }, (_, n) => n).join(),
                `${label}: every row shows its position`,
              )
            if (/handler reads/.test(label))
              assert.equal(store.picked, kind.jsx.includes('store.pick') ? 5 : 0, `${label}: the row it was given`)
            // The list is told when the array has other rows or another order.
            if (kind.own && STRUCTURAL.test(label))
              assert.equal((globalThis as any).__synced, before + 1, `${label}: onItemSync ran once`)
            await page.sameAsFresh(label)
          }
        } finally {
          page.close()
        }
      })
    })
  }
}
