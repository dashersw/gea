import { describe, it } from 'node:test'
import { KINDS, runScenario, type Members, type Scenario } from '../helpers/live-page'

// One object can be held in several places: two fields of a store, two rows
// of nested lists, two stores, a store and the state of a component. A write
// through any of them has to reach whatever shows the object through another.
// Each scenario runs on the three stores, and after every change the page
// must equal a first render of the same state.

const state = () => ({
  items: [
    { id: 1, name: 'a', tags: ['t'], done: false, more: { city: 'X' }, seen: new Set(['s']) },
    { id: 2, name: 'b', tags: [], done: false, more: { city: 'Y' }, seen: new Set() },
    { id: 3, name: 'c', tags: [], done: true, more: { city: 'Z' }, seen: new Set() },
  ] as any[],
  picked: null as any,
  other: null as any,
  pairs: [
    ['x', 1],
    ['y', 2],
    ['z', 3],
  ] as any[],
  fav: [] as any[],
  groups: [
    {
      id: 'g1',
      members: [
        { id: 1, name: 'm1' },
        { id: 2, name: 'm2' },
      ],
    },
    { id: 'g2', members: [{ id: 3, name: 'm3' }] },
  ] as any[],
})

const second = () => ({ editing: null as any, list: [] as any[] })

const li = (rows: string[]) => rows.map((row) => `<li>${row}</li>`).join('')
const list = `<ul>{store.items.map((i) => <li key={i.id}>{i.name}</li>)}</ul>`

/** The list of the items and what stands beside it. */
const page = (rows: string[], rest = '') => `<div><ul>${li(rows)}</ul>${rest}</div>`
const withPicked = (rows: string[], picked: string) => page(rows, `<p>${picked}</p>`)
const withList = (rows: string[], others: string[]) => page(rows, `<ol>${li(others)}</ol>`)
const withBoth = (rows: string[], editing: string, others: string[]) =>
  page(rows, `<p>${editing}</p><ol>${li(others)}</ol>`)

const groups = (first: string[], last: string[], picked: string) =>
  `<div>${[first, last].map((names) => `<section>${names.map((name) => `<b>${name}</b>`).join('')}</section>`).join('')}<p>${picked}</p></div>`

const joined = (first: string[], last: string[]) =>
  `<div>${[first, last].map((names) => `<section><i>${names.join('+')}</i>${names.map((name) => `<b>${name}</b>`).join('')}</section>`).join('')}</div>`

// Each group as a count of its members and a row for each.
const counted = (...lists: string[][]) =>
  `<div>${lists.map((names) => `<section><i>${names.length}</i>${names.map((name) => `<b>${name}</b>`).join('')}</section>`).join('')}</div>`
const countedGroups = `<div>{store.groups.map((g) => <section key={g.id}><i>{g.members.length}</i>{g.members.map((m) => <b key={m.id}>{m.name}</b>)}</section>)}</div>`

const getters: Members = (Base) =>
  class Other extends Base {
    get shown() {
      return this.list.filter((i: any) => i.id !== 2)
    }
    get all() {
      return this.list
    }
  }

const shownAndAll = (rows: string[], shown: string[], all: string[]) =>
  page(rows, `<ol>${li(shown)}</ol><nav>${all.map((name) => `<a>${name}</a>`).join('')}</nav>`)

/** A row as four lists show it: id, name, city, tags, done. */
type Shown = [id: number, name: string, city: string, tags: string[], done?: boolean]

// Four lists over the same rows: options, numbered names, a nested field with
// a list of tags, and a child component.
const four = (...rows: Shown[]) =>
  `<div><select>${rows.map(([id, name]) => `<option value="${id}">${name}</option>`).join('')}</select>` +
  `<ul>${rows.map(([, name], n) => `<li>${n + 1}:${name}</li>`).join('')}</ul>` +
  `<ol>${rows.map(([, , city, tags]) => `<li>${city}${tags.map((tag) => `<em>${tag}</em>`).join('')}</li>`).join('')}</ol>` +
  `<nav>${rows.map(([, name, , , done]) => `<a><span class="${done ? 'on' : ''}">${name}</span></a>`).join('')}</nav></div>` +
  ` || select value="${rows[0]?.[0] ?? ''}"${rows.map((_row, n) => `, option ${n === 0}`).join('')}`

const fourLists = `<div><select>{store.fav.map((i) => <option key={i.id} value={String(i.id)}>{i.name}</option>)}</select><ul>{store.fav.map((i, n) => <li key={i.id}>{n + 1}:{i.name}</li>)}</ul><ol>{store.fav.map((i) => <li key={i.id}>{i.more.city}{i.tags.map((t) => <em key={t}>{t}</em>)}</li>)}</ol><nav>{store.fav.map((i) => <a key={i.id}><Badge text={i.name} on={i.done} /></a>)}</nav></div>`

const nameAndCity = `<ul>{store.items.map((i) => <li key={i.id}>{i.name}{i.more.city}</li>)}</ul>`

// The state with rows that sit in other fields from the start: no field has handed them out.
const heldFromTheStart = () => {
  const held = state()
  held.picked = held.items[0]
  held.fav = [held.items[1]]
  return held
}

const scenarios: Scenario[] = [
  {
    name: 'the same object in two fields',
    state,
    jsx: `<div>${list}<p>{store.picked?.name}</p></div>`,
    first: withPicked(['a', 'b', 'c'], ''),
    steps: [
      [(s) => (s.store.picked = s.store.items[1]), withPicked(['a', 'b', 'c'], 'b')],
      [(s) => (s.store.items[1].name = 'B'), withPicked(['a', 'B', 'c'], 'B')],
      [(s) => (s.store.picked.name = 'C'), withPicked(['a', 'C', 'c'], 'C')],
      [(s) => (s.store.picked = s.store.items[0]), withPicked(['a', 'C', 'c'], 'a')],
      [(s) => (s.store.items[0].name = 'A'), withPicked(['A', 'C', 'c'], 'A')],
      [(s) => (s.store.items[1].name = 'again'), withPicked(['A', 'again', 'c'], 'A')],
      [(s) => (s.store.picked.name = 'A2'), withPicked(['A2', 'again', 'c'], 'A2')],
      [(s) => (s.store.picked = null), withPicked(['A2', 'again', 'c'], '')],
      [(s) => (s.store.items[0].name = 'A3'), withPicked(['A3', 'again', 'c'], '')],
    ],
  },
  {
    name: 'an object from outside, put into two fields',
    state,
    jsx: `<div>${list}<p>{store.picked?.name}</p></div>`,
    first: withPicked(['a', 'b', 'c'], ''),
    steps: [
      [
        (s) => {
          const o = { id: 9, name: 'n' }
          s.store.items.push(o)
          s.store.picked = o
        },
        withPicked(['a', 'b', 'c', 'n'], 'n'),
      ],
      [(s) => (s.store.picked.name = 'N'), withPicked(['a', 'b', 'c', 'N'], 'N')],
      [(s) => (s.store.items[3].name = 'M'), withPicked(['a', 'b', 'c', 'M'], 'M')],
      [(s) => (s.store.picked.name = 'N2'), withPicked(['a', 'b', 'c', 'N2'], 'N2')],
    ],
  },
  {
    name: 'a row written through a field that nothing shows',
    state,
    jsx: `<div>${list}</div>`,
    first: page(['a', 'b', 'c']),
    steps: [
      [
        (s) => {
          const o = { id: 9, name: 'n' }
          s.store.items.push(o)
          s.store.other = o
        },
        page(['a', 'b', 'c', 'n']),
      ],
      [(s) => (s.store.other.name = 'N'), page(['a', 'b', 'c', 'N'])],
      [(s) => (s.store.other = s.store.items[0]), page(['a', 'b', 'c', 'N'])],
      [(s) => (s.store.other.name = 'via other'), page(['via other', 'b', 'c', 'N'])],
      [(s) => (s.store.other.name = 'twice'), page(['twice', 'b', 'c', 'N'])],
    ],
  },
  {
    name: 'an object inside a shared object',
    state,
    jsx: `<div><ul>{store.items.map((i) => <li key={i.id}>{i.more.city}</li>)}</ul><p>{store.picked?.more.city}</p></div>`,
    first: withPicked(['X', 'Y', 'Z'], ''),
    steps: [
      [(s) => (s.store.picked = s.store.items[1]), withPicked(['X', 'Y', 'Z'], 'Y')],
      [(s) => (s.store.items[1].more.city = 'Q'), withPicked(['X', 'Q', 'Z'], 'Q')],
      [(s) => (s.store.picked.more.city = 'R'), withPicked(['X', 'R', 'Z'], 'R')],
      [(s) => (s.store.picked.more = { city: 'S' }), withPicked(['X', 'S', 'Z'], 'S')],
      [(s) => (s.store.items[1].more.city = 'T'), withPicked(['X', 'T', 'Z'], 'T')],
    ],
  },
  {
    name: 'an array inside a shared object',
    state,
    jsx: `<div><ul>{store.items.map((i) => <li key={i.id}>{i.tags.join(',')}</li>)}</ul><p>{store.picked?.tags.join(',')}</p></div>`,
    first: withPicked(['t', '', ''], ''),
    steps: [
      [(s) => (s.store.picked = s.store.items[0]), withPicked(['t', '', ''], 't')],
      [(s) => s.store.items[0].tags.push('u'), withPicked(['t,u', '', ''], 't,u')],
      [(s) => s.store.picked.tags.push('v'), withPicked(['t,u,v', '', ''], 't,u,v')],
      [(s) => (s.store.picked.tags = ['w']), withPicked(['w', '', ''], 'w')],
      [(s) => (s.store.items[0].tags[0] = 'x'), withPicked(['x', '', ''], 'x')],
      [(s) => s.store.picked.tags.splice(0, 1), withPicked(['', '', ''], '')],
    ],
  },
  {
    name: 'a set inside a shared object',
    state,
    jsx: `<div><ul>{store.items.map((i) => <li key={i.id}>{[...i.seen].join(',')}</li>)}</ul><p>{store.picked ? [...store.picked.seen].join(',') : ''}</p></div>`,
    first: withPicked(['s', '', ''], ''),
    steps: [
      [(s) => (s.store.picked = s.store.items[0]), withPicked(['s', '', ''], 's')],
      [(s) => s.store.items[0].seen.add('t'), withPicked(['s,t', '', ''], 's,t')],
      [(s) => s.store.picked.seen.add('u'), withPicked(['s,t,u', '', ''], 's,t,u')],
      [(s) => s.store.items[0].seen.delete('s'), withPicked(['t,u', '', ''], 't,u')],
    ],
  },
  {
    name: 'a field of a shared object, deleted',
    state,
    jsx: `<div>${list}<p>{store.picked?.name ?? 'none'}</p></div>`,
    first: withPicked(['a', 'b', 'c'], 'none'),
    steps: [
      [(s) => (s.store.picked = s.store.items[1]), withPicked(['a', 'b', 'c'], 'b')],
      [(s) => delete s.store.items[1].name, withPicked(['a', '', 'c'], 'none')],
      [(s) => (s.store.picked.name = 'back'), withPicked(['a', 'back', 'c'], 'back')],
      [(s) => delete s.store.picked.name, withPicked(['a', '', 'c'], 'none')],
    ],
  },
  {
    name: 'a method of the store that writes every row',
    state,
    members: (Base) =>
      class extends Base {
        clearDone() {
          this.items.forEach((i: any) => {
            i.done = false
          })
        }
      },
    jsx: `<div><ul>{store.items.map((i) => <li key={i.id}>{String(i.done)}</li>)}</ul><p>{String(store.picked?.done)}</p></div>`,
    first: withPicked(['false', 'false', 'true'], 'undefined'),
    steps: [
      [(s) => (s.store.picked = s.store.items[2]), withPicked(['false', 'false', 'true'], 'true')],
      [(s) => s.store.clearDone(), withPicked(['false', 'false', 'false'], 'false')],
      [(s) => (s.store.picked.done = true), withPicked(['false', 'false', 'true'], 'true')],
      [(s) => s.store.clearDone(), withPicked(['false', 'false', 'false'], 'false')],
    ],
  },
  {
    name: 'a row held by two lists of the store',
    state,
    jsx: `<div>${list}<ol>{store.fav.map((i) => <li key={i.id}>{i.name}</li>)}</ol></div>`,
    first: withList(['a', 'b', 'c'], []),
    steps: [
      [(s) => s.store.fav.push(s.store.items[0]), withList(['a', 'b', 'c'], ['a'])],
      [(s) => (s.store.items[0].name = 'in both'), withList(['in both', 'b', 'c'], ['in both'])],
      [(s) => (s.store.fav[0].name = 'again'), withList(['again', 'b', 'c'], ['again'])],
      [
        (s) => {
          const o = { id: 7, name: 'out' }
          s.store.items.push(o)
          s.store.fav.push(o)
        },
        withList(['again', 'b', 'c', 'out'], ['again', 'out']),
      ],
      [(s) => (s.store.fav[1].name = 'raw1'), withList(['again', 'b', 'c', 'raw1'], ['again', 'raw1'])],
      [(s) => (s.store.items[3].name = 'raw2'), withList(['again', 'b', 'c', 'raw2'], ['again', 'raw2'])],
      [
        (s) => s.store.items.forEach((i: any) => (i.name += '!')),
        withList(['again!', 'b!', 'c!', 'raw2!'], ['again!', 'raw2!']),
      ],
      [
        (s) => s.store.fav.forEach((i: any) => (i.name += '?')),
        withList(['again!?', 'b!', 'c!', 'raw2!?'], ['again!?', 'raw2!?']),
      ],
      [(s) => s.store.fav.splice(0, 1), withList(['again!?', 'b!', 'c!', 'raw2!?'], ['raw2!?'])],
      [(s) => (s.store.items[0].name = 'only items'), withList(['only items', 'b!', 'c!', 'raw2!?'], ['raw2!?'])],
    ],
  },
  {
    // A member that sits in the lists of two groups changes a row of each.
    name: 'a member of two nested lists',
    state,
    jsx: `<div>{store.groups.map((g) => <section key={g.id}>{g.members.map((m) => <b key={m.id}>{m.name}</b>)}</section>)}<p>{store.picked?.name}</p></div>`,
    first: groups(['m1', 'm2'], ['m3'], ''),
    steps: [
      [(s) => (s.store.picked = s.store.groups[0].members[1]), groups(['m1', 'm2'], ['m3'], 'm2')],
      [(s) => (s.store.picked.name = 'P'), groups(['m1', 'P'], ['m3'], 'P')],
      [(s) => (s.store.groups[0].members[1].name = 'Q'), groups(['m1', 'Q'], ['m3'], 'Q')],
      [(s) => s.store.groups[1].members.push(s.store.picked), groups(['m1', 'Q'], ['m3', 'Q'], 'Q')],
      [(s) => (s.store.picked.name = 'both'), groups(['m1', 'both'], ['m3', 'both'], 'both')],
      [(s) => (s.store.groups[1].members[1].name = 'third'), groups(['m1', 'third'], ['m3', 'third'], 'third')],
      [(s) => (s.store.groups[0].members[1].name = 'fourth'), groups(['m1', 'fourth'], ['m3', 'fourth'], 'fourth')],
      [(s) => s.store.groups[0].members.splice(1, 1), groups(['m1'], ['m3', 'fourth'], 'fourth')],
      [(s) => (s.store.picked.name = 'one left'), groups(['m1'], ['m3', 'one left'], 'one left')],
      [
        (s) => (s.store.groups = [s.store.groups[1], s.store.groups[0]]),
        groups(['m3', 'one left'], ['m1'], 'one left'),
      ],
      [(s) => (s.store.picked.name = 'moved'), groups(['m3', 'moved'], ['m1'], 'moved')],
      [(s) => s.store.groups[1].members.push(s.store.picked), groups(['m3', 'moved'], ['m1', 'moved'], 'moved')],
      [(s) => (s.store.groups[0].members[1].name = 'last'), groups(['m3', 'last'], ['m1', 'last'], 'last')],
    ],
  },
  {
    name: 'a member in two nested lists, shown as rows and as joined text',
    state,
    jsx: `<div>{store.groups.map((g) => <section key={g.id}><i>{g.members.map((m) => m.name).join('+')}</i>{g.members.map((m) => <b key={m.id}>{m.name}</b>)}</section>)}</div>`,
    first: joined(['m1', 'm2'], ['m3']),
    steps: [
      [
        (s) => {
          const m = { id: 7, name: 'shared' }
          s.store.groups[0].members.push(m)
          s.store.groups[1].members.push(m)
        },
        joined(['m1', 'm2', 'shared'], ['m3', 'shared']),
      ],
      [(s) => (s.store.groups[0].members[2].name = 'S1'), joined(['m1', 'm2', 'S1'], ['m3', 'S1'])],
      [(s) => (s.store.groups[1].members[1].name = 'S2'), joined(['m1', 'm2', 'S2'], ['m3', 'S2'])],
      [(s) => s.store.groups[1].members.pop(), joined(['m1', 'm2', 'S2'], ['m3'])],
      [(s) => (s.store.groups[0].members[2].name = 'S3'), joined(['m1', 'm2', 'S3'], ['m3'])],
    ],
  },
  {
    name: 'rows of one store held by another store',
    stores: { store: { state }, other: { state: second } },
    jsx: `<div>${list}<p>{other.editing?.name}</p><ol>{other.list.map((i) => <li key={i.id}>{i.name}</li>)}</ol></div>`,
    first: withBoth(['a', 'b', 'c'], '', []),
    steps: [
      [(s) => (s.other.editing = s.store.items[0]), withBoth(['a', 'b', 'c'], 'a', [])],
      [(s) => (s.other.editing.name = 'E'), withBoth(['E', 'b', 'c'], 'E', [])],
      [(s) => (s.store.items[0].name = 'F'), withBoth(['F', 'b', 'c'], 'F', [])],
      [(s) => (s.other.list = s.store.items.slice(0, 2)), withBoth(['F', 'b', 'c'], 'F', ['F', 'b'])],
      [(s) => (s.store.items[1].name = 'G'), withBoth(['F', 'G', 'c'], 'F', ['F', 'G'])],
      [(s) => (s.other.list[0].name = 'H'), withBoth(['H', 'G', 'c'], 'H', ['H', 'G'])],
      [(s) => (s.other.editing = null), withBoth(['H', 'G', 'c'], '', ['H', 'G'])],
      [(s) => (s.store.items[0].name = 'I'), withBoth(['I', 'G', 'c'], '', ['I', 'G'])],
      [(s) => s.other.list.push(s.store.items[2]), withBoth(['I', 'G', 'c'], '', ['I', 'G', 'c'])],
      [(s) => s.store.items.forEach((i: any) => (i.name += '!')), withBoth(['I!', 'G!', 'c!'], '', ['I!', 'G!', 'c!'])],
      [(s) => s.other.list.splice(0, 1), withBoth(['I!', 'G!', 'c!'], '', ['G!', 'c!'])],
      [(s) => (s.store.items[0].name = 'gone there'), withBoth(['gone there', 'G!', 'c!'], '', ['G!', 'c!'])],
      [(s) => (s.other.list = []), withBoth(['gone there', 'G!', 'c!'], '', [])],
      [(s) => (s.store.items[1].name = 'last'), withBoth(['gone there', 'last', 'c!'], '', [])],
    ],
  },
  {
    // Neither store has handed the object out when the other one gets it.
    name: 'an object from outside, put into two stores',
    stores: { store: { state }, other: { state: second } },
    jsx: `<div>${list}<ol>{other.list.map((i) => <li key={i.id}>{i.name}</li>)}</ol></div>`,
    first: withList(['a', 'b', 'c'], []),
    steps: [
      [
        (s) => {
          const o = { id: 9, name: 'n' }
          s.store.items.push(o)
          s.other.list = [o]
        },
        withList(['a', 'b', 'c', 'n'], ['n']),
      ],
      [(s) => (s.other.list[0].name = 'N'), withList(['a', 'b', 'c', 'N'], ['N'])],
      [(s) => (s.store.items[3].name = 'M'), withList(['a', 'b', 'c', 'M'], ['M'])],
      [
        (s) => {
          const q = { id: 8, name: 'q' }
          s.other.list.push(q)
          s.store.items.push(q)
        },
        withList(['a', 'b', 'c', 'M', 'q'], ['M', 'q']),
      ],
      [(s) => (s.store.items[4].name = 'Q'), withList(['a', 'b', 'c', 'M', 'Q'], ['M', 'Q'])],
      [(s) => (s.other.list[1].name = 'Q2'), withList(['a', 'b', 'c', 'M', 'Q2'], ['M', 'Q2'])],
    ],
  },
  {
    name: 'lists over getters of another store',
    stores: { store: { state }, other: { state: second, members: getters } },
    jsx: `<div>${list}<ol>{other.shown.map((i) => <li key={i.id}>{i.name}</li>)}</ol><nav>{other.all.map((i) => <a key={i.id}>{i.name}</a>)}</nav></div>`,
    first: shownAndAll(['a', 'b', 'c'], [], []),
    steps: [
      [(s) => (s.other.list = s.store.items.slice()), shownAndAll(['a', 'b', 'c'], ['a', 'c'], ['a', 'b', 'c'])],
      [(s) => (s.store.items[0].name = 'A'), shownAndAll(['A', 'b', 'c'], ['A', 'c'], ['A', 'b', 'c'])],
      [(s) => (s.store.items[1].name = 'B'), shownAndAll(['A', 'B', 'c'], ['A', 'c'], ['A', 'B', 'c'])],
      [(s) => (s.other.list[0].name = 'A2'), shownAndAll(['A2', 'B', 'c'], ['A2', 'c'], ['A2', 'B', 'c'])],
      [
        (s) => {
          const o = { id: 9, name: 'n' }
          s.store.items.push(o)
          s.other.list.push(o)
        },
        shownAndAll(['A2', 'B', 'c', 'n'], ['A2', 'c', 'n'], ['A2', 'B', 'c', 'n']),
      ],
      [
        (s) => (s.store.items[3].name = 'N'),
        shownAndAll(['A2', 'B', 'c', 'N'], ['A2', 'c', 'N'], ['A2', 'B', 'c', 'N']),
      ],
    ],
  },
  {
    // The getter hands the array out as it is: nothing reads the rows on the way.
    name: 'a list over a getter that returns a field of another store',
    stores: { store: { state }, other: { state: second, members: getters } },
    jsx: `<div>${list}<ol>{other.all.map((i) => <li key={i.id}>{i.name}</li>)}</ol></div>`,
    first: withList(['a', 'b', 'c'], []),
    steps: [
      [(s) => (s.other.list = s.store.items.slice(1)), withList(['a', 'b', 'c'], ['b', 'c'])],
      [(s) => (s.store.items[1].name = 'B'), withList(['a', 'B', 'c'], ['B', 'c'])],
      [(s) => (s.store.items[0].name = 'A'), withList(['A', 'B', 'c'], ['B', 'c'])],
      [
        (s) => {
          const o = { id: 9, name: 'n' }
          s.other.list.push(o)
          s.store.items.push(o)
        },
        withList(['A', 'B', 'c', 'n'], ['B', 'c', 'n']),
      ],
      [(s) => (s.store.items[3].name = 'N'), withList(['A', 'B', 'c', 'N'], ['B', 'c', 'N'])],
    ],
  },
  {
    // The lists over the second field never read the rows through the store.
    name: 'rows put into a second field as a new array, then written through the first',
    state,
    pre: `function Badge({ text, on }: any) { return <span class={{ on }}>{text}</span> }`,
    jsx: fourLists,
    first: four(),
    steps: [
      [(s) => (s.store.fav = s.store.items.slice(0, 2)), four([1, 'a', 'X', ['t']], [2, 'b', 'Y', []])],
      [(s) => (s.store.items[0].name = 'A'), four([1, 'A', 'X', ['t']], [2, 'b', 'Y', []])],
      [(s) => s.store.items.forEach((i: any) => (i.name += '!')), four([1, 'A!', 'X', ['t']], [2, 'b!', 'Y', []])],
      [(s) => (s.store.items[1].more.city = 'far'), four([1, 'A!', 'X', ['t']], [2, 'b!', 'far', []])],
      [(s) => (s.store.items[1].done = true), four([1, 'A!', 'X', ['t']], [2, 'b!', 'far', [], true])],
      [(s) => (s.store.items[0].tags = ['x', 'y']), four([1, 'A!', 'X', ['x', 'y']], [2, 'b!', 'far', [], true])],
      [(s) => s.store.items[0].tags.push('z'), four([1, 'A!', 'X', ['x', 'y', 'z']], [2, 'b!', 'far', [], true])],
      [
        (s) => (s.store.fav = s.store.items.filter((i: any) => i.done)),
        four([2, 'b!', 'far', [], true], [3, 'c!', 'Z', [], true]),
      ],
      [(s) => (s.store.items[2].name = 'last'), four([2, 'b!', 'far', [], true], [3, 'last', 'Z', [], true])],
      [
        (s) => s.store.fav.push(s.store.items[0]),
        four([2, 'b!', 'far', [], true], [3, 'last', 'Z', [], true], [1, 'A!', 'X', ['x', 'y', 'z']]),
      ],
      [
        (s) => (s.store.items[0].more = { city: 'new' }),
        four([2, 'b!', 'far', [], true], [3, 'last', 'Z', [], true], [1, 'A!', 'new', ['x', 'y', 'z']]),
      ],
      [
        (s) => (s.store.items[0].more.city = 'newer'),
        four([2, 'b!', 'far', [], true], [3, 'last', 'Z', [], true], [1, 'A!', 'newer', ['x', 'y', 'z']]),
      ],
    ],
  },
  {
    // The object below the row is new, so only one field has handed it out.
    name: 'an object inside a shared object, replaced and then written',
    state,
    jsx: `<div>${nameAndCity}<p>{store.picked?.more.city}</p></div>`,
    first: withPicked(['aX', 'bY', 'cZ'], ''),
    steps: [
      [(s) => (s.store.picked = s.store.items[0]), withPicked(['aX', 'bY', 'cZ'], 'X')],
      [(s) => (s.store.items[0].more = { city: 'blue' }), withPicked(['ablue', 'bY', 'cZ'], 'blue')],
      [(s) => (s.store.picked.more.city = 'x'), withPicked(['ax', 'bY', 'cZ'], 'x')],
      [(s) => (s.store.items[0].more.city = 'back'), withPicked(['aback', 'bY', 'cZ'], 'back')],
      [(s) => (s.store.picked.more = { city: 'p' }), withPicked(['ap', 'bY', 'cZ'], 'p')],
      [(s) => (s.store.items[0].more.city = 'q'), withPicked(['aq', 'bY', 'cZ'], 'q')],
      [(s) => (s.store.picked.more.city = 'r'), withPicked(['ar', 'bY', 'cZ'], 'r')],
    ],
  },
  {
    name: 'a write below a row that another field held from the start',
    state: heldFromTheStart,
    jsx: `<div>${nameAndCity}<p>{store.picked?.more.city}</p></div>`,
    first: withPicked(['aX', 'bY', 'cZ'], 'X'),
    steps: [
      [(s) => (s.store.picked.more.city = 'x'), withPicked(['ax', 'bY', 'cZ'], 'x')],
      [(s) => (s.store.fav[0].more.city = 'y'), withPicked(['ax', 'by', 'cZ'], 'x')],
      [(s) => (s.store.picked.more = { city: 'n' }), withPicked(['an', 'by', 'cZ'], 'n')],
      [(s) => (s.store.picked.more.city = 'deep'), withPicked(['adeep', 'by', 'cZ'], 'deep')],
      [(s) => (s.store.fav[0].name = 'B'), withPicked(['adeep', 'By', 'cZ'], 'deep')],
    ],
  },
  {
    name: 'a write below an object from outside that two stores hold',
    stores: { store: { state }, other: { state: second } },
    jsx: `<div>${nameAndCity}<p>{other.editing?.more.city}</p></div>`,
    first: withPicked(['aX', 'bY', 'cZ'], ''),
    steps: [
      [
        (s) => {
          const o = { id: 9, name: 'n', more: { city: 'o' } }
          s.store.items.push(o)
          s.other.editing = o
        },
        withPicked(['aX', 'bY', 'cZ', 'no'], 'o'),
      ],
      [(s) => (s.other.editing.more.city = 'deep'), withPicked(['aX', 'bY', 'cZ', 'ndeep'], 'deep')],
      [(s) => (s.other.editing.more = { city: 'new' }), withPicked(['aX', 'bY', 'cZ', 'nnew'], 'new')],
      [(s) => (s.other.editing.more.city = 'newer'), withPicked(['aX', 'bY', 'cZ', 'nnewer'], 'newer')],
      [(s) => (s.store.items[3].more.city = 'back'), withPicked(['aX', 'bY', 'cZ', 'nback'], 'back')],
    ],
  },
  {
    // What the store hands out is put back into it: the rows, not what wraps them.
    name: 'an array of rows of the store, assigned to a field of a row',
    state,
    jsx: `<div>{store.groups.map((g) => <section key={g.id}>{g.members.map((m) => <b key={m.id}>{m.name}</b>)}</section>)}<p>{store.picked?.name}</p></div>`,
    first: groups(['m1', 'm2'], ['m3'], ''),
    steps: [
      [
        (s) => (s.store.groups[1].members = s.store.groups[0].members.slice().reverse()),
        groups(['m1', 'm2'], ['m2', 'm1'], ''),
      ],
      [(s) => (s.store.groups[0].members[0].name = 'M'), groups(['M', 'm2'], ['m2', 'M'], '')],
      [(s) => (s.store.groups[1].members[0].name = 'N'), groups(['M', 'N'], ['N', 'M'], '')],
      [
        (s) => (s.store.groups[1].members = s.store.groups[1].members.filter((m: any) => m.id !== 2)),
        groups(['M', 'N'], ['M'], ''),
      ],
      [(s) => (s.store.groups[1].members[0].name = 'O'), groups(['O', 'N'], ['O'], '')],
    ],
  },
  {
    // A row that was updated keeps following the store in the lists inside it.
    name: 'a member put into a second group after both groups were updated',
    state,
    jsx: countedGroups,
    first: counted(['m1', 'm2'], ['m3']),
    steps: [
      [(s) => s.store.groups[0].members.splice(0, 1), counted(['m2'], ['m3'])],
      [(s) => s.store.groups[0].members.push(s.store.groups[1].members[0]), counted(['m2', 'm3'], ['m3'])],
      [(s) => (s.store.groups[0].title = 'Zed'), counted(['m2', 'm3'], ['m3'])],
      [(s) => (s.store.groups[1].members[0].name = 'green'), counted(['m2', 'green'], ['green'])],
      [(s) => (s.store.groups[0].members[1].name = 'blue'), counted(['m2', 'blue'], ['blue'])],
    ],
  },
  {
    name: 'a group added later that takes members of the first',
    state,
    jsx: countedGroups,
    first: counted(['m1', 'm2'], ['m3']),
    steps: [
      [(s) => s.store.groups.push({ id: 'g9', members: [] }), counted(['m1', 'm2'], ['m3'], [])],
      [(s) => s.store.groups[2].members.push(s.store.groups[0].members[0]), counted(['m1', 'm2'], ['m3'], ['m1'])],
      [(s) => (s.store.groups[0].members[0].name = 'x'), counted(['x', 'm2'], ['m3'], ['x'])],
      [(s) => (s.store.groups[2].members[0].name = 'y'), counted(['y', 'm2'], ['m3'], ['y'])],
      [(s) => s.store.groups[2].members.push({ id: 77, name: 'm77' }), counted(['y', 'm2'], ['m3'], ['y', 'm77'])],
      [
        (s) => s.store.groups[0].members.push(s.store.groups[2].members[1]),
        counted(['y', 'm2', 'm77'], ['m3'], ['y', 'm77']),
      ],
      [(s) => (s.store.groups[2].members[1].name = 'z'), counted(['y', 'm2', 'z'], ['m3'], ['y', 'z'])],
    ],
  },
  {
    name: 'rows of a store held in the state of a component',
    state,
    pre: `class Mine extends Component {
      mine = [] as any[]
      constructor() { super(); this.mine = store.items.slice(0, 2) }
      template() { return <ol>{this.mine.map((i) => <li key={i.id}>{i.name}</li>)}</ol> }
    }`,
    jsx: `<div>${list}<Mine /></div>`,
    first: withList(['a', 'b', 'c'], ['a', 'b']),
    steps: [
      [(s) => (s.store.items[1].name = 'G'), withList(['a', 'G', 'c'], ['a', 'G'])],
      [(s) => (s.store.items[0].name = 'H'), withList(['H', 'G', 'c'], ['H', 'G'])],
      [(s) => (s.store.items[2].name = 'not there'), withList(['H', 'G', 'not there'], ['H', 'G'])],
      [(s) => s.store.items.forEach((i: any) => (i.name += '!')), withList(['H!', 'G!', 'not there!'], ['H!', 'G!'])],
    ],
  },
  {
    // No record names a row that is an array, so its bindings follow the store.
    name: 'rows that are arrays, each with a condition on what it holds',
    state,
    jsx: `<ol>{store.pairs.map(([k, v]) => <li key={k} class={{ big: v > 2 }}>{v > 2 ? <b>{k}={v}</b> : <i>{k}={v}</i>}</li>)}</ol>`,
    first: '<ol><li class=""><i>x=1</i></li><li class=""><i>y=2</i></li><li class="big"><b>z=3</b></li></ol>',
    steps: [
      [
        (s) => (s.store.pairs[0][1] = 7),
        '<ol><li class="big"><b>x=7</b></li><li class=""><i>y=2</i></li><li class="big"><b>z=3</b></li></ol>',
      ],
      [
        (s) => s.store.pairs.reverse(),
        '<ol><li class="big"><b>z=3</b></li><li class=""><i>y=2</i></li><li class="big"><b>x=7</b></li></ol>',
      ],
      [
        (s) => (s.store.pairs[0][1] = 0),
        '<ol><li class=""><i>z=0</i></li><li class=""><i>y=2</i></li><li class="big"><b>x=7</b></li></ol>',
      ],
    ],
  },
  {
    // No list hears of a change to these rows: the array is in no store. The
    // bindings of each row follow the row, and the store tells the row.
    name: 'rows of a store in an array that no store holds',
    state,
    pre: `const kept = { rows: [] as any[] }
    class Kept extends Component {
      constructor() { super(); kept.rows = [store.items[0], store.items[2]] }
      template() {
        return <ol>{kept.rows.map((i) => <li key={i.id} class={{ done: i.done }}>{i.done ? <b>{i.more.city}</b> : <i>{i.name}</i>}</li>)}</ol>
      }
    }`,
    jsx: `<div>${list}<Kept /></div>`,
    first: page(['a', 'b', 'c'], '<ol><li class=""><i>a</i></li><li class="done"><b>Z</b></li></ol>'),
    steps: [
      [
        (s) => (s.store.items[0].done = true),
        page(['a', 'b', 'c'], '<ol><li class="done"><b>X</b></li><li class="done"><b>Z</b></li></ol>'),
      ],
      [
        (s) => (s.store.items[2].more.city = 'Q'),
        page(['a', 'b', 'c'], '<ol><li class="done"><b>X</b></li><li class="done"><b>Q</b></li></ol>'),
      ],
      [
        (s) => (s.store.items[1].name = 'B'),
        page(['a', 'B', 'c'], '<ol><li class="done"><b>X</b></li><li class="done"><b>Q</b></li></ol>'),
      ],
      [
        (s) => {
          s.store.picked = s.store.items[2]
          s.store.picked.done = false
          s.store.picked.name = 'C'
        },
        page(['a', 'B', 'C'], '<ol><li class="done"><b>X</b></li><li class=""><i>C</i></li></ol>'),
      ],
    ],
  },
]

for (const kind of KINDS) {
  describe(`an object held in several places, with ${kind}`, () => {
    for (const scenario of scenarios) it(scenario.name, () => runScenario(scenario, kind))
  })
}
