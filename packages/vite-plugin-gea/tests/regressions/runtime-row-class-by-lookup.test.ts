import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { KINDS, openPage, type AppSource } from '../helpers/live-page'

// A row whose class says whether a field of the store names it:
// `class={store.sel === row.id ? 'on' : ''}`. The list looks the rows up by
// what they are compared by, where one binding a row would do the same. That
// lookup has to mark every row a binding would mark: rows that share what
// they are compared by, a row whose field is written, a row that gives way
// to another. Each list is compared with a first render after every change.

const lists: [name: string, source: AppSource][] = [
  [
    'rows compared by their key',
    { jsx: `<ul>{store.items.map((i) => <li key={i.id} class={store.sel === i.id ? 'on' : ''}>{i.name}</li>)}</ul>` },
  ],
  [
    'rows compared by another field',
    {
      jsx: `<ul>{store.items.map((i) => <li key={i.id} class={store.kind === i.kind ? 'on' : ''}>{i.name}</li>)}</ul>`,
    },
  ],
  [
    'rows compared by their key, beside another node',
    {
      jsx: `<ul><li>head</li>{store.items.map((i) => <li key={i.id} class={store.sel === i.id ? 'on' : ''}>{i.name}</li>)}</ul>`,
    },
  ],
  [
    'rows compared by another field, with a number shown',
    {
      jsx: `<ul>{store.items.map((i, n) => <li key={i.id} class={i.kind === store.kind ? 'on' : ''}>{n}:{i.name}</li>)}</ul>`,
    },
  ],
  [
    'rows compared by a field of an object in the store',
    {
      jsx: `<ul>{store.items.map((i) => <li key={i.id} class={store.pick.kind === i.kind ? 'on' : ''}>{i.name}</li>)}</ul>`,
    },
  ],
  [
    'rows compared by their key, the store named second',
    {
      jsx: `<ul>{store.items.map((i, n) => <li key={i.id} class={i.id === store.sel ? 'on' : ''}>{n}:{i.name}</li>)}</ul>`,
    },
  ],
  [
    'rows compared by their key with a field of an object in the store',
    {
      jsx: `<ul>{store.items.map((i) => <li key={i.id} class={store.pick.id === i.id ? 'on' : ''}>{i.name}</li>)}</ul>`,
    },
  ],
  [
    'rows compared by their key that hold a component',
    {
      pre: `class Name extends Component { template({ item }: any) { return <b>{item.name}</b> } }`,
      jsx: `<ul>{store.items.map((i) => <li key={i.id} class={store.sel === i.id ? 'on' : ''}><Name item={i} /></li>)}</ul>`,
    },
  ],
  [
    'rows compared by their key that are clicked',
    {
      jsx: `<ul>{store.items.map((i) => <li key={i.id} class={store.sel === i.id ? 'on' : ''} click={() => (store.sel = i.id)}><b>{i.name}</b><i>{i.kind}</i></li>)}</ul>`,
    },
  ],
  [
    'rows of a derived array compared by their key',
    {
      jsx: `<ul>{store.items.filter((i) => i.name !== 'hidden').map((i) => <li key={i.id} class={store.sel === i.id ? 'on' : ''}>{i.name}</li>)}</ul>`,
    },
  ],
  [
    'rows of a derived array',
    {
      jsx: `<ul>{store.items.filter((i) => i.name !== 'hidden').map((i) => <li key={i.id} class={store.kind === i.kind ? 'on' : ''}>{i.name}</li>)}</ul>`,
    },
  ],
]

const state = () => ({
  sel: 2,
  kind: 'x',
  pick: { kind: 'x', id: 2 },
  items: [
    { id: 1, name: 'a', kind: 'x' },
    { id: 2, name: 'b', kind: 'y' },
    { id: 3, name: 'c', kind: 'x' },
    { id: 4, name: 'd', kind: 'y' },
  ],
})

type Step = [name: string, run: (store: any) => void]

const steps: Step[] = [
  [
    'another is chosen',
    (s) => {
      s.sel = 3
      s.kind = 'y'
      s.pick.kind = 'y'
      s.pick.id = 3
    },
  ],
  ['a row is given what the others are compared by', (s) => (s.items[0].kind = 'y')],
  ['a row loses it', (s) => (s.items[1].kind = 'z')],
  ['a row gives way to another of its key', (s) => (s.items[3] = { id: 4, name: 'D', kind: 'x' })],
  [
    'the first is chosen again',
    (s) => {
      s.sel = 1
      s.kind = 'x'
      s.pick = { kind: 'x', id: 1 }
    },
  ],
  ['a row comes that is chosen', (s) => s.items.push({ id: 5, name: 'e', kind: 'x' })],
  ['the order is turned round', (s) => s.items.reverse()],
  ['a chosen row goes', (s) => s.items.splice(0, 1)],
  ['a row comes twice', (s) => s.items.push(s.items[0])],
  [
    'what both are compared by is chosen',
    (s) => {
      s.sel = s.items[0].id
      s.kind = s.items[0].kind
      s.pick.kind = s.items[0].kind
      s.pick.id = s.items[0].id
    },
  ],
  ['one of the two goes', (s) => s.items.pop()],
  [
    'another object with the key of a row comes',
    (s) => {
      s.items.push({ id: s.items[1].id, name: 'twin', kind: s.items[1].kind })
      s.sel = s.items[1].id
      s.kind = s.items[1].kind
      s.pick.kind = s.items[1].kind
      s.pick.id = s.items[1].id
    },
  ],
  [
    'another key that two rows have is chosen',
    (s) => {
      s.items.push({ id: s.items[0].id, name: 'twin of the first', kind: 'w' }, s.items[0])
      s.sel = s.items[0].id
      s.kind = 'w'
      s.pick = { kind: 'w', id: s.items[0].id }
    },
  ],
  [
    'the first key that two rows have is chosen again',
    (s) => {
      s.sel = s.items[1].id
      s.kind = s.items[1].kind
      s.pick.kind = s.items[1].kind
      s.pick.id = s.items[1].id
    },
  ],
  ['the rows of one key go but one', (s) => s.items.splice(s.items.length - 3, 3)],
  [
    'the one that is left is chosen, and then no row',
    (s) => {
      s.sel = s.items[0].id
      s.pick.id = s.items[0].id
      s.sel = -1
      s.pick.id = -1
    },
  ],
  [
    'none is chosen',
    (s) => {
      s.sel = null
      s.kind = null
      s.pick = { kind: null, id: null }
    },
  ],
  [
    'the rows give way to others, one of them chosen',
    (s) => {
      s.items = [
        { id: 7, name: 'g', kind: 'k' },
        { id: 8, name: 'h', kind: 'k' },
        { id: 9, name: 'i', kind: 'm' },
      ]
      s.sel = 8
      s.kind = 'k'
      s.pick.kind = 'k'
      s.pick.id = 8
    },
  ],
  [
    'a row is written to and chosen in one turn',
    (s) => {
      s.items[2].kind = 'q'
      s.kind = 'q'
      s.pick.kind = 'q'
      s.sel = 9
      s.pick.id = 9
    },
  ],
  [
    'the key of a row is written, and it is chosen',
    (s) => {
      s.items[0].id = 77
      s.sel = 77
      s.pick.id = 77
    },
  ],
  [
    'the key of the chosen row is written',
    (s) => {
      s.items[0].id = 78
    },
  ],
  [
    'a row takes the key that is chosen',
    (s) => {
      s.items[1].id = 77
    },
  ],
  ['the rows turn round and one comes', (s) => s.items.reverse().push({ id: 77, name: 'last', kind: 'q' })],
  [
    'a row takes the key of the chosen row, which keeps it',
    (s) => {
      s.sel = s.items[0].id
      s.pick.id = s.items[0].id
      s.items[1].id = s.items[0].id
    },
  ],
  ['one of the two is given a key of its own', (s) => (s.items[0].id = 500)],
  [
    'the other is given one too, and the first takes the chosen key again',
    (s) => {
      s.items[1].id = 501
      s.items[0].id = s.sel
    },
  ],
  [
    'a third row takes the chosen key, and the first gives it up',
    (s) => {
      s.items[2].id = s.sel
      s.items[0].id = 502
    },
  ],
]

for (const kind of KINDS) {
  describe(`rows the list looks up to mark, with ${kind}`, () => {
    for (const [name, source] of lists) {
      it(name, async () => {
        const page = await openPage(kind, source, { store: { state } })
        try {
          await page.sameAsFresh('at first')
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

// Several lists made by one place in the source, each looking up its own
// rows: a row that goes from one list to another keeps its nodes.

const views = (): Map<object, any[]> => ((globalThis as any).__rowClassViews ??= new Map())

const grouped: [name: string, source: AppSource][] = [
  [
    'lists inside the rows of a list',
    {
      jsx: `<ul>{store.groups.map((g) => <li key={g.id}><ol>{g.items.map((i) => <li key={i.id} class={store.sel === i.id ? 'on' : ''}>{i.name}</li>)}</ol></li>)}</ul>`,
    },
  ],
  [
    'lists of a component that is shown several times',
    {
      pre: `class Group extends Component { template({ group }: any) { return <ol>{group.items.map((i: any) => <li key={i.id} class={store.sel === i.id ? 'on' : ''}>{i.name}</li>)}</ol> } }`,
      jsx: `<div>{store.groups.map((g) => <Group key={g.id} group={g} />)}</div>`,
    },
  ],
  [
    'lists of a component that keeps what is chosen itself',
    {
      pre: `class Group extends Component {
        sel = store.sel
        created() {
          const all = (globalThis as any).__rowClassViews
          all.set(store, [...(all.get(store) ?? []), this])
        }
        template({ group }: any) { return <ol>{group.items.map((i: any) => <li key={i.id} class={this.sel === i.id ? 'on' : ''}>{i.name}</li>)}</ol> }
      }`,
      jsx: `<div>{store.groups.map((g) => <Group key={g.id} group={g} />)}</div>`,
    },
  ],
]

const groupState = () => ({
  sel: 2,
  groups: [
    {
      id: 'g1',
      items: [
        { id: 1, name: 'a' },
        { id: 2, name: 'b' },
      ],
    },
    { id: 'g2', items: [{ id: 3, name: 'c' }] },
    { id: 'g3', items: [] },
  ],
})

/** `id` is chosen: in the store, and in every component that keeps it itself. */
function choose(s: any, id: unknown): void {
  s.sel = id
  for (const view of views().get(s) ?? []) view.sel = id
}

const groupSteps: Step[] = [
  ['a row of another list is chosen', (s) => choose(s, 3)],
  ['the chosen row goes to another list', (s) => s.groups[0].items.push(s.groups[1].items.pop())],
  [
    'it goes on, and another is chosen',
    (s) => {
      s.groups[2].items.push(s.groups[0].items.pop())
      choose(s, 1)
    },
  ],
  [
    'the chosen row goes to another list and is chosen no more',
    (s) => {
      s.groups[1].items.unshift(s.groups[0].items.shift())
      choose(s, 2)
    },
  ],
  [
    'a row stands in two lists and is chosen',
    (s) => {
      s.groups[2].items.push(s.groups[0].items[0])
      choose(s, s.groups[0].items[0].id)
    },
  ],
  ['it stands twice in one list', (s) => s.groups[2].items.push(s.groups[2].items[0])],
  ['another is chosen', (s) => choose(s, 3)],
  ['the one that stands twice is chosen again', (s) => choose(s, 2)],
  [
    'a list gets other rows, one with the chosen key',
    (s) =>
      (s.groups[1].items = [
        { id: 2, name: 'B' },
        { id: 9, name: 'z' },
      ]),
  ],
  ['a list goes', (s) => s.groups.splice(2, 1)],
  ['a list comes with the chosen row', (s) => s.groups.unshift({ id: 'g0', items: [{ id: 2, name: 'first' }] })],
  ['none is chosen', (s) => choose(s, null)],
]

for (const kind of KINDS) {
  describe(`rows that lists of one place look up to mark, with ${kind}`, () => {
    for (const [name, source] of grouped) {
      it(name, async () => {
        views().clear()
        const page = await openPage(kind, source, { store: { state: groupState } })
        try {
          await page.sameAsFresh('at first')
          for (const [label, run] of groupSteps) {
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
