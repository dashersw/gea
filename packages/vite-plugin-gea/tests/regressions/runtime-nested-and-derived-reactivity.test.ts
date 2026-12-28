import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { installDom, flushMicrotasks } from '../../../../tests/helpers/jsdom-setup'
import {
  buildEvalPrelude,
  loadRuntimeModules,
  mergeEvalBindings,
  transformGeaSourceToEvalBody,
} from '../helpers/compile'
import { CompiledStore } from '../../../gea/src/runtime/compiled-store'
import { CompiledLeanStore } from '../../../gea/src/runtime/compiled-lean-store'
import { GEA_PROXY_RAW } from '../../../gea/src/runtime/symbols'

// Each scenario runs against the three stores an application can end up with.
// After every change the mounted page must show the expected text, and must
// equal a page rendered for the first time from a copy of the same state.

type State = Record<string, any>
type Kept = Record<string, any>
type Step = [
  change: (store: any, root: Element) => void,
  expected: string,
  /** A further check on the mounted page, e.g. that a node is still the same one. */
  also?: (root: Element, kept: Kept) => void,
]

interface Scenario {
  name: string
  state: () => State
  /** Module code before the App class, e.g. a child component. */
  pre?: string
  /** Statements at the top of template(). */
  locals?: string
  jsx: string
  first: string
  /** Runs after the first render, to keep something for a later check. */
  remember?: (root: Element, kept: Kept) => void
  steps: Step[]
}

const KINDS = ['Store', 'CompiledStore', 'CompiledLeanStore'] as const

function createStore(kind: (typeof KINDS)[number], Store: any, state: State): any {
  if (kind === 'Store') return new Store(state)
  const store =
    kind === 'CompiledStore' ? new (class extends CompiledStore {})() : new (class extends CompiledLeanStore {})()
  return Object.assign(store, state)
}

function copyState(store: any): State {
  // The objects themselves: a proxy cannot be cloned.
  const raw = store[GEA_PROXY_RAW]
  const copy: State = {}
  for (const key of Object.keys(raw)) copy[key] = structuredClone(raw[key])
  return copy
}

function shape(root: Element): string {
  return root.innerHTML
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/\s(?:id|key|data-gea[\w-]*)="[^"]*"/g, '')
    .replace(/\sstyle="display:\s*contents;?"/g, '')
    .replace(/<span><\/span>/g, '')
}

function text(root: Element): string {
  const rows = [...root.querySelectorAll('[data-t]')]
  const clean = (value: string | null) => (value ?? '').replace(/\s+/g, ' ').trim()
  return (rows.length ? rows.map((node) => clean(node.textContent)) : [clean(root.textContent)]).join('|')
}

async function check(scenario: Scenario, kind: (typeof KINDS)[number]) {
  const restore = installDom()
  const views: any[] = []
  try {
    const [{ default: Component }, { Store }] = await loadRuntimeModules(
      `gaps-${kind}-${scenario.name.replace(/\W/g, '')}`,
    )
    const body =
      buildEvalPrelude() +
      (await transformGeaSourceToEvalBody(
        `
        import { Component } from '@geajs/core'
        ${scenario.pre ?? ''}
        export default class App extends Component {
          template() {
            ${scenario.locals ?? ''}
            return ${scenario.jsx}
          }
        }
      `,
        `/virtual/Gaps${scenario.name.replace(/\W/g, '')}.tsx`,
      ))
    const mount = (store: any) => {
      const all = mergeEvalBindings({ Component, store })
      const App = new Function(...Object.keys(all), `${body}\nreturn App;`)(...Object.values(all))
      const root = document.createElement('div')
      document.body.appendChild(root)
      const view = new App()
      views.push(view)
      view.render(root)
      return { root, view }
    }
    const store = createStore(kind, Store, scenario.state())
    const live = mount(store)
    await flushMicrotasks()
    assert.equal(text(live.root), scenario.first, 'first render')
    const kept: Kept = {}
    scenario.remember?.(live.root, kept)
    for (const [index, [change, expected, also]] of scenario.steps.entries()) {
      change(store, live.root)
      await flushMicrotasks()
      const label = `step ${index + 1}: ${change.toString().replace(/\s+/g, ' ')}`
      assert.equal(text(live.root), expected, label)
      also?.(live.root, kept)
      const fresh = mount(createStore(kind, Store, copyState(store)))
      await flushMicrotasks()
      assert.equal(shape(live.root), shape(fresh.root), `${label} (same as a first render)`)
      fresh.view.dispose()
      fresh.root.remove()
    }
  } finally {
    for (const view of views) {
      try {
        view.dispose()
      } catch {
        /* already disposed */
      }
    }
    restore()
  }
}

const groups = () => ({
  groups: [
    {
      id: 1,
      name: 'A',
      items: [
        { id: 1, name: 'a1' },
        { id: 2, name: 'a2' },
      ],
    },
    { id: 2, name: 'B', items: [{ id: 3, name: 'b1' }] },
  ],
})

// Two instances of one component, each listing the rows of its group.
const columns = () => ({
  picked: '',
  groups: [
    {
      id: 1,
      name: 'A',
      items: [
        { id: 1, name: 'a1', done: true },
        { id: 2, name: 'a2', done: false },
      ],
    },
    { id: 2, name: 'B', items: [{ id: 3, name: 'b1', done: false }] },
  ],
})

const board = `<div>{store.groups.map((g) => <Column key={g.id} title={g.name} items={g.items} />)}<p data-t>{store.picked}</p></div>`

// The first row of the first group goes to the end of the second, in one update.
const moveFirst = (s: any) => {
  const [row] = s.groups[0].items.splice(0, 1)
  s.groups[1].items.push(row)
}

const clickRow = (index: number) => (_: any, root: Element) =>
  (root.querySelectorAll('li')[index] as HTMLElement).click()

const items = () => ({
  items: [
    { id: 1, label: 'one', done: false, rank: 3 },
    { id: 2, label: 'two', done: true, rank: 1 },
    { id: 3, label: 'three', done: false, rank: 2 },
  ],
})

const scenarios: Scenario[] = [
  {
    name: 'a list inside a list row',
    state: groups,
    jsx: `<div>{store.groups.map((g) => (
      <section key={g.id} data-t>
        <h3>{g.name}:</h3>
        <ul>{g.items.map((it) => <li key={it.id}>{it.name} </li>)}</ul>
      </section>
    ))}</div>`,
    first: 'A:a1 a2|B:b1',
    steps: [
      [(s) => s.groups[0].items.push({ id: 4, name: 'a3' }), 'A:a1 a2 a3|B:b1'],
      [(s) => (s.groups[0].items[0].name = 'A1'), 'A:A1 a2 a3|B:b1'],
      [(s) => (s.groups[1].items = [{ id: 5, name: 'b2' }]), 'A:A1 a2 a3|B:b2'],
      [(s) => s.groups[0].items.splice(1, 1), 'A:A1 a3|B:b2'],
      [(s) => s.groups[0].items.reverse(), 'A:a3 A1|B:b2'],
      [(s) => s.groups[0].items.sort((a: any, b: any) => a.id - b.id), 'A:A1 a3|B:b2'],
      [(s) => s.groups.push({ id: 3, name: 'C', items: [{ id: 6, name: 'c1' }] }), 'A:A1 a3|B:b2|C:c1'],
      [(s) => (s.groups[2].items[0].name = 'C1'), 'A:A1 a3|B:b2|C:C1'],
      [(s) => s.groups.reverse(), 'C:C1|B:b2|A:A1 a3'],
      [(s) => s.groups[2].items.push({ id: 7, name: 'a4' }), 'C:C1|B:b2|A:A1 a3 a4'],
      [(s) => (s.groups[1].name = 'BB'), 'C:C1|BB:b2|A:A1 a3 a4'],
    ],
  },
  {
    name: 'a list of arrays',
    state: () => ({
      grid: [
        [1, 2],
        [3, 4],
      ],
    }),
    jsx: `<table>{store.grid.map((row, r) => (
      <tr key={r} data-t>{row.map((cell, c) => <td key={c}>{cell},</td>)}</tr>
    ))}</table>`,
    first: '1,2,|3,4,',
    steps: [
      [(s) => (s.grid[0][1] = 9), '1,9,|3,4,'],
      [(s) => s.grid[1].push(5), '1,9,|3,4,5,'],
      [(s) => s.grid.push([7, 8]), '1,9,|3,4,5,|7,8,'],
      [(s) => (s.grid[2] = [6]), '1,9,|3,4,5,|6,'],
    ],
  },
  {
    name: 'a property two levels inside a row',
    state: () => ({
      items: [
        { id: 1, owner: { name: 'Ann', address: { city: 'Ankara' } } },
        { id: 2, owner: { name: 'Cem', address: { city: 'Izmir' } } },
      ],
    }),
    jsx: `<ul>{store.items.map((item) => (
      <li key={item.id} data-t>{item.owner.name} {item.owner.address.city}</li>
    ))}</ul>`,
    first: 'Ann Ankara|Cem Izmir',
    steps: [
      [(s) => (s.items[0].owner.name = 'Bob'), 'Bob Ankara|Cem Izmir'],
      [(s) => (s.items[1].owner.address.city = 'Bursa'), 'Bob Ankara|Cem Bursa'],
      [(s) => (s.items[0].owner = { name: 'Can', address: { city: 'Adana' } }), 'Can Adana|Cem Bursa'],
      [(s) => (s.items[0].owner.address = { city: 'Mersin' }), 'Can Mersin|Cem Bursa'],
      [
        (s) => {
          s.items[0].owner.name = 'Ece'
          s.items[1].owner.name = 'Efe'
        },
        'Ece Mersin|Efe Bursa',
      ],
    ],
  },
  {
    name: 'an array the parent lists and also passes to a child',
    state: items,
    pre: `function List({ items }) { return <ul>{items.map((i) => <li key={i.id} data-t>c:{i.label}</li>)}</ul> }`,
    jsx: `<div><List items={store.items} /><ol>{store.items.map((i) => <li key={i.id} data-t>p:{i.label}</li>)}</ol></div>`,
    first: 'c:one|c:two|c:three|p:one|p:two|p:three',
    steps: [
      [(s) => (s.items[0].label = 'ONE'), 'c:ONE|c:two|c:three|p:ONE|p:two|p:three'],
      [(s) => s.items.reverse(), 'c:three|c:two|c:ONE|p:three|p:two|p:ONE'],
      [(s) => (s.items[1] = { id: 2, label: 'TWO', done: false, rank: 1 }), 'c:three|c:TWO|c:ONE|p:three|p:TWO|p:ONE'],
      [
        (s) => s.items.push({ id: 4, label: 'four', done: false, rank: 4 }),
        'c:three|c:TWO|c:ONE|c:four|p:three|p:TWO|p:ONE|p:four',
      ],
      [(s) => s.items.splice(0, 1), 'c:TWO|c:ONE|c:four|p:TWO|p:ONE|p:four'],
      [(s) => (s.items[2].label = 'FOUR'), 'c:TWO|c:ONE|c:FOUR|p:TWO|p:ONE|p:FOUR'],
      [
        (s) => {
          for (const item of s.items) item.label += '!'
          s.items[0].done = true
        },
        'c:TWO!|c:ONE!|c:FOUR!|p:TWO!|p:ONE!|p:FOUR!',
      ],
    ],
  },
  {
    name: 'the same array in a plain list and in a conditional list',
    state: () => ({
      on: true,
      pairs: [
        ['a', 1],
        ['b', 2],
      ],
    }),
    jsx: `<div>
      <p>{store.pairs.map(([a, b]) => <b key={a} data-t>{a}{b}</b>)}</p>
      <p>{store.on && store.pairs.map(([a, b], i) => <i key={a} data-t>{i}{a}{b}</i>)}</p>
    </div>`,
    first: 'a1|b2|0a1|1b2',
    steps: [
      [(s) => (s.pairs[0] = ['x', 10]), 'x10|b2|0x10|1b2'],
      [(s) => s.pairs.reverse(), 'b2|x10|0b2|1x10'],
      [(s) => s.pairs.push(['c', 3]), 'b2|x10|c3|0b2|1x10|2c3'],
      [(s) => (s.on = false), 'b2|x10|c3'],
      [(s) => (s.on = true), 'b2|x10|c3|0b2|1x10|2c3'],
    ],
  },
  {
    name: 'a filtered list',
    state: items,
    jsx: `<ul>{store.items.filter((i) => !i.done).map((i) => <li key={i.id} data-t>{i.label}</li>)}</ul>`,
    first: 'one|three',
    steps: [
      [(s) => (s.items[0].label = 'ONE'), 'ONE|three'],
      [(s) => (s.items[1].done = false), 'ONE|two|three'],
      [(s) => (s.items[1].label = 'TWO'), 'ONE|TWO|three'],
      [(s) => (s.items[0].done = true), 'TWO|three'],
      [(s) => s.items.push({ id: 4, label: 'four', done: false, rank: 0 }), 'TWO|three|four'],
      [(s) => (s.items[3].label = 'FOUR'), 'TWO|three|FOUR'],
    ],
  },
  {
    name: 'the row number in a filtered list',
    state: items,
    jsx: `<ul>{store.items.filter((i) => !i.done).map((i, n) => <li key={i.id} data-t>{n + 1}.{i.label}</li>)}</ul>`,
    first: '1.one|2.three',
    steps: [
      [(s) => (s.items[1].done = false), '1.one|2.two|3.three'],
      [(s) => (s.items[0].done = true), '1.two|2.three'],
      [(s) => s.items.reverse(), '1.three|2.two'],
      [(s) => s.items.push({ id: 4, label: 'four', done: false, rank: 0 }), '1.three|2.two|3.four'],
    ],
  },
  {
    name: 'the row number in a list inside an object',
    state: () => ({
      user: {
        tags: [
          { id: 1, t: 'a' },
          { id: 2, t: 'b' },
          { id: 3, t: 'c' },
        ],
      },
    }),
    jsx: `<ul>{store.user.tags.map((tag, n) => <li key={tag.id} data-t>{n}:{tag.t}</li>)}</ul>`,
    first: '0:a|1:b|2:c',
    steps: [
      [(s) => s.user.tags.reverse(), '0:c|1:b|2:a'],
      [(s) => s.user.tags.splice(0, 1), '0:b|1:a'],
      [(s) => (s.user.tags[1].t = 'A'), '0:b|1:A'],
      [(s) => s.user.tags.unshift({ id: 4, t: 'd' }), '0:d|1:b|2:A'],
    ],
  },
  {
    name: 'a list of texts inside an object',
    state: () => ({ user: { tags: ['a', 'b'] } }),
    jsx: `<ul>{store.user.tags.map((tag, n) => <li key={n} data-t>{tag}</li>)}</ul>`,
    first: 'a|b',
    steps: [
      [(s) => (s.user.tags[0] = 'x'), 'x|b'],
      [(s) => s.user.tags.push('c'), 'x|b|c'],
      [(s) => s.user.tags.reverse(), 'c|b|x'],
      [(s) => (s.user.tags = ['q']), 'q'],
    ],
  },
  {
    name: 'a condition and a conditional list inside a list row',
    state: groups,
    jsx: `<div>{store.groups.map((g) => (
      <section key={g.id} data-t>
        {g.open && <b>open </b>}
        {g.open && g.items.map((it) => <i key={it.id}>{it.name} </i>)}
        {g.items.length > 1 ? <u>many</u> : <u>few</u>}
      </section>
    ))}</div>`,
    first: 'many|few',
    steps: [
      [(s) => (s.groups[0].open = true), 'open a1 a2 many|few'],
      [(s) => (s.groups[0].items[1].name = 'A2'), 'open a1 A2 many|few'],
      [(s) => s.groups[1].items.push({ id: 9, name: 'b2' }), 'open a1 A2 many|many'],
      [(s) => (s.groups[1].open = true), 'open a1 A2 many|open b1 b2 many'],
      [(s) => s.groups[0].items.pop(), 'open a1 few|open b1 b2 many'],
      [(s) => (s.groups[0].open = false), 'few|open b1 b2 many'],
    ],
  },
  {
    name: 'a sliced list',
    state: items,
    jsx: `<ul>{store.items.slice(0, 2).map((i) => <li key={i.id} data-t>{i.label}</li>)}</ul>`,
    first: 'one|two',
    steps: [
      [(s) => (s.items[1].label = 'TWO'), 'one|TWO'],
      [(s) => s.items.reverse(), 'three|TWO'],
      [(s) => (s.items[0].label = 'THREE'), 'THREE|TWO'],
    ],
  },
  {
    name: 'a concatenated list',
    state: () => ({ ...items(), more: [{ id: 9, label: 'nine' }] }),
    jsx: `<ul>{store.items.concat(store.more).map((i) => <li key={i.id} data-t>{i.label}</li>)}</ul>`,
    first: 'one|two|three|nine',
    steps: [
      [(s) => (s.items[0].label = 'ONE'), 'ONE|two|three|nine'],
      [(s) => (s.more[0].label = 'NINE'), 'ONE|two|three|NINE'],
      [(s) => s.more.push({ id: 10, label: 'ten' }), 'ONE|two|three|NINE|ten'],
    ],
  },
  {
    name: 'a list from a local variable',
    state: items,
    locals: `const open = store.items.filter((i) => !i.done)`,
    jsx: `<ul>{open.map((i) => <li key={i.id} data-t>{i.label}</li>)}</ul>`,
    first: 'one|three',
    steps: [
      [(s) => (s.items[2].label = 'THREE'), 'one|THREE'],
      [(s) => (s.items[1].done = false), 'one|two|THREE'],
    ],
  },
  {
    name: 'a sorted copy',
    state: items,
    jsx: `<ul>{[...store.items].sort((a, b) => a.rank - b.rank).map((i) => <li key={i.id} data-t>{i.label} {i.rank}</li>)}</ul>`,
    first: 'two 1|three 2|one 3',
    steps: [
      [(s) => (s.items[0].label = 'ONE'), 'two 1|three 2|ONE 3'],
      [(s) => (s.items[0].rank = 0), 'ONE 0|two 1|three 2'],
      [(s) => (s.items[2].rank = 9), 'ONE 0|two 1|three 9'],
      [
        (s) => {
          s.items[1].rank = 10
          s.items[1].label = 'TWO'
        },
        'ONE 0|three 9|TWO 10',
      ],
    ],
  },
  {
    name: 'the length of an array inside a row',
    state: () => ({
      items: [
        { id: 1, tags: ['a'] },
        { id: 2, tags: [] },
      ],
    }),
    jsx: `<ul>{store.items.map((item) => <li key={item.id} data-t>{item.tags.length} {item.tags[0]}</li>)}</ul>`,
    first: '1 a|0',
    steps: [
      [(s) => s.items[0].tags.push('b'), '2 a|0'],
      [(s) => s.items[1].tags.push('c'), '2 a|1 c'],
      [(s) => s.items[0].tags.pop(), '1 a|1 c'],
      [(s) => (s.items[0].tags[0] = 'z'), '1 z|1 c'],
      [(s) => s.items[1].tags.splice(0, 1), '1 z|0'],
      [(s) => (s.items[0].tags = []), '0|0'],
    ],
  },
  {
    name: 'a Map, a Set and a Date changed in place',
    state: () => ({ map: new Map([['a', 1]]), set: new Set([1]), date: new Date(0) }),
    jsx: `<p>
      <b data-t>{store.map.size} {store.map.get('a')}</b>
      <b data-t>{store.set.size} {store.set.has(2) ? 'yes' : 'no'}</b>
      <b data-t>{store.date.getTime()}</b>
      <b data-t>{[...store.map.keys()].join(',')}</b>
    </p>`,
    first: '1 1|1 no|0|a',
    steps: [
      [(s) => s.map.set('a', 2), '1 2|1 no|0|a'],
      [(s) => s.map.set('b', 3), '2 2|1 no|0|a,b'],
      [(s) => s.map.delete('a'), '1|1 no|0|b'],
      [(s) => s.set.add(2), '1|2 yes|0|b'],
      [(s) => s.set.delete(2), '1|1 no|0|b'],
      [(s) => s.set.clear(), '1|0 no|0|b'],
      [(s) => s.date.setTime(5), '1|0 no|5|b'],
      [(s) => s.date.setFullYear(2000, 0, 1), `1|0 no|${new Date(5).setFullYear(2000, 0, 1)}|b`],
      [(s) => s.map.clear(), '0|0 no|' + new Date(5).setFullYear(2000, 0, 1) + '|'],
      [(s) => (s.map = new Map([['q', 7]])), '1|0 no|' + new Date(5).setFullYear(2000, 0, 1) + '|q'],
      [(s) => s.map.set('a', 8), '2 8|0 no|' + new Date(5).setFullYear(2000, 0, 1) + '|q,a'],
    ],
  },
  {
    name: 'a Map listed by its entries',
    state: () => ({
      byId: new Map([
        [1, 'one'],
        [2, 'two'],
      ]),
    }),
    jsx: `<ul>{[...store.byId].map(([id, label]) => <li key={id} data-t>{id}:{label}</li>)}</ul>`,
    first: '1:one|2:two',
    steps: [
      [(s) => s.byId.set(3, 'three'), '1:one|2:two|3:three'],
      [(s) => s.byId.set(1, 'ONE'), '1:ONE|2:two|3:three'],
      [(s) => s.byId.delete(2), '1:ONE|3:three'],
    ],
  },
  {
    name: 'an undefined value at a text position',
    state: () => ({ a: undefined, b: null, c: 'c' }),
    jsx: `<div><p data-t>{store.a}</p><p data-t>{store.b}</p><p data-t>{store.a} x</p><p data-t>{store.c}</p></div>`,
    first: '||x|c',
    steps: [
      [(s) => (s.a = 0), '0||0 x|c'],
      [(s) => (s.a = undefined), '||x|c'],
      [(s) => (s.c = undefined), '||x|'],
      [(s) => (s.c = 'd'), '||x|d'],
    ],
  },
  {
    name: 'a choice between two lists',
    state: () => ({ flag: true, a: [{ id: 1, n: 'a1' }], b: [{ id: 2, n: 'b1' }], msg: 'none' }),
    jsx: `<div>
      <ul data-t>{store.flag ? store.a.map((x) => <li key={x.id}>{x.n} </li>) : store.b.map((x) => <li key={x.id}>{x.n} </li>)}</ul>
      <ul data-t>{store.flag ? store.a.map((x) => <li key={x.id}>{x.n} </li>) : 'empty'}</ul>
      <ul data-t>{store.flag ? store.msg : store.b.map((x) => <li key={x.id}>{x.n} </li>)}</ul>
    </div>`,
    first: 'a1|a1|none',
    steps: [
      [(s) => s.a.push({ id: 3, n: 'a2' }), 'a1 a2|a1 a2|none'],
      [(s) => (s.a[0].n = 'A1'), 'A1 a2|A1 a2|none'],
      [(s) => (s.msg = 'nothing'), 'A1 a2|A1 a2|nothing'],
      [(s) => (s.flag = false), 'b1|empty|b1'],
      [(s) => s.b.push({ id: 4, n: 'b2' }), 'b1 b2|empty|b1 b2'],
      [(s) => (s.flag = true), 'A1 a2|A1 a2|nothing'],
      [(s) => s.a.reverse(), 'a2 A1|a2 A1|nothing'],
    ],
  },
  {
    name: 'array destructuring in a list callback',
    state: () => ({ scores: { ann: 1, bob: 2 } }),
    jsx: `<ul>{Object.entries(store.scores).map(([name, score]) => <li key={name} data-t>{name}={score}</li>)}</ul>`,
    first: 'ann=1|bob=2',
    steps: [
      [(s) => (s.scores.ann = 5), 'ann=5|bob=2'],
      [(s) => (s.scores.cem = 3), 'ann=5|bob=2|cem=3'],
      [(s) => delete s.scores.bob, 'ann=5|cem=3'],
    ],
  },
  {
    name: 'object patterns with defaults, nesting and rest in a list callback',
    state: () => ({
      rows: [
        { id: 1, name: 'a', meta: { size: 3 }, x: 1, y: 2 },
        { id: 2, meta: { size: 4 }, x: 5, y: 6 },
      ],
    }),
    jsx: `<ul>{store.rows.map(({ id, name = 'none', meta: { size }, ...rest }) => (
      <li key={id} data-t>{name} {size} {Object.keys(rest).join('')}</li>
    ))}</ul>`,
    first: 'a 3 xy|none 4 xy',
    steps: [
      [(s) => (s.rows[1].name = 'b'), 'a 3 xy|b 4 xy'],
      [(s) => (s.rows[0].meta.size = 9), 'a 9 xy|b 4 xy'],
      [(s) => (s.rows[0].z = 1), 'a 9 xyz|b 4 xy'],
      [(s) => s.rows.reverse(), 'b 4 xy|a 9 xyz'],
    ],
  },
  {
    name: 'a row moved to another instance of the component it reads',
    state: columns,
    pre: `class Column extends Component {
      template({ title, items }) {
        return <ul>{items.map((it) => (
          <li key={it.id} data-t click={() => (store.picked = it.name + ' in ' + title)}>
            {it.name}@{title}{it.done && <b>!</b>}
          </li>
        ))}</ul>
      }
    }`,
    jsx: board,
    first: 'a1@A!|a2@A|b1@B|',
    steps: [
      [moveFirst, 'a2@A|b1@B|a1@B!|'],
      [(s) => (s.groups[1].name = 'B2'), 'a2@A|b1@B2|a1@B2!|'],
      [clickRow(2), 'a2@A|b1@B2|a1@B2!|a1 in B2'],
      [(s) => s.groups.splice(0, 1), 'b1@B2|a1@B2!|a1 in B2'],
      [(s) => (s.groups[0].items[1].name = 'a1x'), 'b1@B2|a1x@B2!|a1 in B2'],
      [(s) => (s.groups[0].items[1].done = false), 'b1@B2|a1x@B2|a1 in B2'],
      [(s) => (s.groups[0].items[1].done = true), 'b1@B2|a1x@B2!|a1 in B2'],
    ],
  },
  {
    name: 'a row moved to another instance of a component whose local it reads',
    state: columns,
    pre: `class Column extends Component {
      template({ title, items }) {
        const label = (name) => name + '/' + title
        return <ul>{items.map((it) => <li key={it.id} data-t>{label(it.name)}</li>)}</ul>
      }
    }`,
    jsx: board,
    first: 'a1/A|a2/A|b1/B|',
    steps: [
      [moveFirst, 'a2/A|b1/B|a1/B|'],
      [(s) => s.groups.splice(0, 1), 'b1/B|a1/B|'],
      [(s) => (s.groups[0].items[1].name = 'a1x'), 'b1/B|a1x/B|'],
    ],
  },
  {
    name: 'a row that reads nothing of its component moves with its node',
    state: columns,
    pre: `class Column extends Component {
      template({ items }) {
        return <ul>{items.map((it) => (
          <li key={it.id} data-t click={() => (store.picked = it.name)}>{it.name}{it.done && <b>!</b>}</li>
        ))}</ul>
      }
    }`,
    jsx: board,
    first: 'a1!|a2|b1|',
    remember: (root, kept) => (kept.row = root.querySelectorAll('li')[0]),
    steps: [
      [moveFirst, 'a2|b1|a1!|', (root, kept) => assert.equal(root.querySelectorAll('li')[2], kept.row, 'same node')],
      [(s) => s.groups.splice(0, 1), 'b1|a1!|'],
      [(s) => (s.groups[0].items[1].name = 'a1x'), 'b1|a1x!|'],
      [(s) => (s.groups[0].items[1].done = false), 'b1|a1x|'],
      [(s) => (s.groups[0].items[1].done = true), 'b1|a1x!|'],
      [clickRow(1), 'b1|a1x!|a1x', (root, kept) => assert.equal(root.querySelectorAll('li')[1], kept.row, 'same node')],
    ],
  },
  {
    name: 'rows moved out of a component that is removed in the same update',
    state: columns,
    pre: `class Column extends Component {
      template({ items }) {
        return <ul>{items.map((it) => <li key={it.id} data-t>{it.name}{it.done && <b>!</b>}</li>)}</ul>
      }
    }`,
    jsx: board,
    first: 'a1!|a2|b1|',
    steps: [
      [
        (s) => {
          const rows = s.groups[0].items.splice(0)
          s.groups[1].items.push(...rows)
          s.groups.splice(0, 1)
        },
        'b1|a1!|a2|',
      ],
      [(s) => (s.groups[0].items[1].name = 'a1x'), 'b1|a1x!|a2|'],
      [(s) => (s.groups[0].items[2].done = true), 'b1|a1x!|a2!|'],
      [(s) => (s.groups[0].items[1].done = false), 'b1|a1x|a2!|'],
    ],
  },
  {
    name: 'a row whose object is replaced by another with the same key',
    state: () => ({ picked: '', ...items() }),
    jsx: `<div><ul>{store.items.map((i) => (
      <li key={i.id} data-t click={() => (store.picked = i.label)}>
        {i.label}{i.done && <b>!</b>}{i.rank > 2 ? <i>hi</i> : <u>lo</u>}
      </li>
    ))}</ul><p data-t>{store.picked}</p></div>`,
    first: 'onehi|two!lo|threelo|',
    steps: [
      [(s) => (s.items[1] = { id: 2, label: 'TWO', done: false, rank: 5 }), 'onehi|TWOhi|threelo|'],
      [clickRow(1), 'onehi|TWOhi|threelo|TWO'],
      [(s) => (s.items[1].done = true), 'onehi|TWO!hi|threelo|TWO'],
      [
        (s) => (s.items = s.items.map((i: any) => ({ ...i, label: i.label + '2', done: !i.done }))),
        'one2!hi|TWO2hi|three2!lo|TWO',
      ],
      [clickRow(0), 'one2!hi|TWO2hi|three2!lo|one2'],
      [(s) => (s.items[2].rank = 9), 'one2!hi|TWO2hi|three2!hi|one2'],
    ],
  },
  {
    name: 'the same replacement in a list of a component',
    state: () => ({ picked: '', ...items() }),
    pre: `class Rows extends Component {
      template({ rows, tag }) {
        return <ul>{rows.map((i) => (
          <li key={i.id} data-t click={() => (store.picked = i.label + tag)}>
            {i.label}{i.done && <b>!</b>}{i.rank > 2 ? <i>hi</i> : <u>lo</u>}
          </li>
        ))}</ul>
      }
    }`,
    jsx: `<div><Rows rows={store.items} tag="#" /><p data-t>{store.picked}</p></div>`,
    first: 'onehi|two!lo|threelo|',
    steps: [
      [(s) => (s.items[1] = { id: 2, label: 'TWO', done: false, rank: 5 }), 'onehi|TWOhi|threelo|'],
      [clickRow(1), 'onehi|TWOhi|threelo|TWO#'],
      [(s) => (s.items[1].done = true), 'onehi|TWO!hi|threelo|TWO#'],
      [
        (s) => (s.items = s.items.map((i: any) => ({ ...i, label: i.label + '2', done: !i.done }))),
        'one2!hi|TWO2hi|three2!lo|TWO#',
      ],
      [clickRow(0), 'one2!hi|TWO2hi|three2!lo|one2#'],
      [(s) => (s.items[2].rank = 9), 'one2!hi|TWO2hi|three2!hi|one2#'],
    ],
  },
  {
    name: 'a row replaced by another object with its key, in another instance',
    state: columns,
    pre: `class Column extends Component {
      template({ items }) {
        return <ul>{items.map((it) => <li key={it.id} data-t>{it.name}{it.done && <b>!</b>}</li>)}</ul>
      }
    }`,
    jsx: board,
    first: 'a1!|a2|b1|',
    remember: (root, kept) => (kept.row = root.querySelectorAll('li')[0]),
    steps: [
      [
        (s) => {
          s.groups[0].items.splice(0, 1)
          s.groups[1].items.push({ id: 1, name: 'new', done: false })
        },
        'a2|b1|new|',
      ],
      [(s) => (s.groups[1].items[1].done = true), 'a2|b1|new!|'],
      [(s) => (s.groups[1].items[1].name = 'newer'), 'a2|b1|newer!|'],
      [moveFirst, 'b1|newer!|a2|'],
      [(s) => s.groups.splice(0, 1), 'b1|newer!|a2|'],
      [(s) => (s.groups[0].items[2].done = true), 'b1|newer!|a2!|'],
    ],
  },
  {
    name: 'the same replacement in a conditional list',
    state: columns,
    pre: `class Column extends Component {
      template({ items }) {
        return <ul>{items.length > 0 && items.map((it) => <li key={it.id} data-t>{it.name}{it.done && <b>!</b>}</li>)}</ul>
      }
    }`,
    jsx: board,
    first: 'a1!|a2|b1|',
    remember: (root, kept) => (kept.row = root.querySelectorAll('li')[0]),
    steps: [
      [
        (s) => {
          s.groups[0].items.splice(0, 1)
          s.groups[1].items.push({ id: 1, name: 'new', done: false })
        },
        'a2|b1|new|',
      ],
      [(s) => (s.groups[1].items[1].done = true), 'a2|b1|new!|'],
      [(s) => (s.groups[1].items[1].name = 'newer'), 'a2|b1|newer!|'],
      [moveFirst, 'b1|newer!|a2|'],
      [(s) => s.groups.splice(0, 1), 'b1|newer!|a2|'],
      [(s) => (s.groups[0].items[2].done = true), 'b1|newer!|a2!|'],
    ],
  },
  {
    name: 'a conditional list in a component, with rows moved to another instance',
    state: columns,
    pre: `class Column extends Component {
      template({ title, items }) {
        return <ul>{items.length
          ? items.map((it) => <li key={it.id} data-t>{it.name}@{title}</li>)
          : <li data-t>none@{title}</li>}</ul>
      }
    }`,
    jsx: board,
    first: 'a1@A|a2@A|b1@B|',
    steps: [
      [moveFirst, 'a2@A|b1@B|a1@B|'],
      [(s) => (s.groups[1].name = 'B2'), 'a2@A|b1@B2|a1@B2|'],
      [moveFirst, 'none@A|b1@B2|a1@B2|a2@B2|'],
      [(s) => s.groups.splice(0, 1), 'b1@B2|a1@B2|a2@B2|'],
      [(s) => (s.groups[0].items[2].name = 'a2x'), 'b1@B2|a1@B2|a2x@B2|'],
    ],
  },
  {
    name: 'a component in a row, moved to another instance of the component around it',
    state: columns,
    pre: `function Card({ name, group }) { return <li data-t>{name}@{group}</li> }
    class Column extends Component {
      template({ title, items }) {
        return <ul>{items.map((it) => <Card key={it.id} name={it.name} group={title} />)}</ul>
      }
    }`,
    jsx: board,
    first: 'a1@A|a2@A|b1@B|',
    steps: [
      [moveFirst, 'a2@A|b1@B|a1@B|'],
      [(s) => (s.groups[1].name = 'B2'), 'a2@A|b1@B2|a1@B2|'],
      [(s) => s.groups.splice(0, 1), 'b1@B2|a1@B2|'],
      [(s) => (s.groups[0].items[1].name = 'a1x'), 'b1@B2|a1x@B2|'],
    ],
  },
]

for (const kind of KINDS) {
  describe(`nested and derived data stays current with ${kind}`, () => {
    for (const scenario of scenarios) it(scenario.name, () => check(scenario, kind))
  })
}
