import { describe, it } from 'node:test'
import { KINDS, runScenario, type Scenario } from '../helpers/live-page'

// A page shows what the store holds whatever kind of value that is and
// however it got there: an array turned into text, an object kept in a Map
// or a Set, one array held by two fields, rows that are frozen.

const rows = (...ids: number[]) => ids.map((id) => ({ id }))
const ul = (...items: Array<string | number>) => `<ul>${items.map((item) => `<li>${item}</li>`).join('')}</ul>`
const ol = (...items: Array<string | number>) => `<ol>${items.map((item) => `<li>${item}</li>`).join('')}</ol>`
const both = (...items: number[]) => `<div>${ul(...items)}${ol(...items)}</div>`

const twoLists = `<div><ul>{store.a.map((i) => <li key={i.id}>{i.id}</li>)}</ul><ol>{store.b.map((i) => <li key={i.id}>{i.id}</li>)}</ol></div>`

const scenarios: Scenario[] = [
  {
    name: 'an array turned into text',
    state: () => ({ tags: ['a', 'b'] }),
    jsx: `<p>{String(store.tags)} {\`\${store.tags}\`} {store.tags + ''} {store.tags.toString()} {store.tags.constructor === Array ? 'Array' : 'other'}</p>`,
    first: `<p>a,b a,b a,b a,b Array</p>`,
    steps: [
      [(s) => s.store.tags.push('c'), `<p>a,b,c a,b,c a,b,c a,b,c Array</p>`],
      [(s) => s.store.tags.reverse(), `<p>c,b,a c,b,a c,b,a c,b,a Array</p>`],
      [(s) => (s.store.tags = []), `<p>    Array</p>`],
    ],
  },
  {
    name: 'an array as a child and as an attribute',
    state: () => ({ tags: ['a'] }),
    jsx: `<p title={store.tags}>{store.tags}</p>`,
    first: `<p title="a">a</p>`,
    steps: [
      [(s) => s.store.tags.push('b'), `<p title="a,b">a,b</p>`],
      [(s) => s.store.tags.reverse(), `<p title="b,a">b,a</p>`],
      [(s) => s.store.tags.splice(0, 1), `<p title="a">a</p>`],
    ],
  },
  {
    name: 'objects kept in a Map and in a Set',
    state: () => ({ byId: new Map([[1, { name: 'a' }]]), bag: new Set([{ name: 's' }]) }),
    jsx: `<p>{store.byId.get(1).name}|{[...store.byId.values()].map((v) => v.name).join()}|{[...store.bag].map((v) => v.name).join()}</p>`,
    first: `<p>a|a|s</p>`,
    steps: [
      [(s) => (s.store.byId.get(1).name = 'b'), `<p>b|b|s</p>`],
      [(s) => ([...s.store.bag][0].name = 't'), `<p>b|b|t</p>`],
      [(s) => s.store.byId.set(2, { name: 'z' }), `<p>b|b,z|t</p>`],
      [(s) => (s.store.byId.get(2).name = 'y'), `<p>b|b,y|t</p>`],
      [(s) => s.store.bag.forEach((member: any) => (member.name = 'u')), `<p>b|b,y|u</p>`],
    ],
  },
  {
    name: 'one array given to a second field later',
    state: () => ({ a: rows(1, 2, 3), b: [] }),
    jsx: twoLists,
    first: `<div>${ul(1, 2, 3)}<ol></ol></div>`,
    steps: [
      [(s) => (s.store.b = s.store.a), both(1, 2, 3)],
      [(s) => s.store.a.reverse(), both(3, 2, 1)],
      [(s) => s.store.b.sort((x: any, y: any) => x.id - y.id), both(1, 2, 3)],
      [(s) => s.store.a.push({ id: 4 }), both(1, 2, 3, 4)],
      [(s) => s.store.b.splice(0, 1), both(2, 3, 4)],
      [(s) => (s.store.a[0] = { id: 9 }), both(9, 3, 4)],
    ],
  },
  {
    name: 'one array in two fields from the start',
    state: () => {
      const a = rows(1, 2, 3)
      return { a, b: a }
    },
    jsx: twoLists,
    first: both(1, 2, 3),
    steps: [
      [(s) => s.store.b.reverse(), both(3, 2, 1)],
      [(s) => s.store.a.unshift({ id: 0 }), both(0, 3, 2, 1)],
      [(s) => s.store.b.sort((x: any, y: any) => x.id - y.id), both(0, 1, 2, 3)],
    ],
  },
  {
    name: 'rows that are frozen',
    state: () => ({ items: [Object.freeze({ id: 1, name: 'a' }), Object.freeze({ id: 2, name: 'b' })] }),
    jsx: `<ul>{store.items.map((i) => <li key={i.id}>{i.name}</li>)}</ul>`,
    first: ul('a', 'b'),
    steps: [
      [(s) => (s.store.items[0] = Object.freeze({ id: 1, name: 'A' })), ul('A', 'b')],
      [(s) => s.store.items.push(Object.freeze({ id: 3, name: 'c' })), ul('A', 'b', 'c')],
      [(s) => s.store.items.reverse(), ul('c', 'b', 'A')],
      [(s) => s.store.items.sort((x: any, y: any) => x.id - y.id), ul('A', 'b', 'c')],
      [
        (s) => (s.store.items = s.store.items.map((i: any) => Object.freeze({ ...i, name: i.name + '!' }))),
        ul('A!', 'b!', 'c!'),
      ],
      [(s) => s.store.items.splice(0, 1), ul('b!', 'c!')],
    ],
  },
  {
    name: 'a sealed row, an object inside a frozen row and a frozen tree',
    state: () => ({
      sealed: [Object.seal({ id: 1, name: 's' })],
      nested: [Object.freeze({ id: 1, meta: { n: 1 } })],
      deep: Object.freeze({ user: Object.freeze({ city: 'Ankara' }) }),
    }),
    jsx: `<div><ol>{store.sealed.map((i) => <li key={i.id}>{i.name}</li>)}</ol><ul>{store.nested.map((i) => <li key={i.id}>{i.meta.n}</li>)}</ul><p>{store.deep.user.city} {store.nested[0].meta.n}</p></div>`,
    first: `<div>${ol('s')}${ul(1)}<p>Ankara 1</p></div>`,
    steps: [
      [(s) => (s.store.sealed[0].name = 'S'), `<div>${ol('S')}${ul(1)}<p>Ankara 1</p></div>`],
      [(s) => (s.store.nested[0].meta.n = 2), `<div>${ol('S')}${ul(2)}<p>Ankara 2</p></div>`],
      [
        (s) => (s.store.deep = Object.freeze({ user: Object.freeze({ city: 'Izmir' }) })),
        `<div>${ol('S')}${ul(2)}<p>Izmir 2</p></div>`,
      ],
    ],
  },
]

for (const kind of KINDS) {
  describe(`values of every kind in a page, on a ${kind}`, () => {
    for (const scenario of scenarios) {
      it(scenario.name, () => runScenario(scenario, kind))
    }
  })
}
