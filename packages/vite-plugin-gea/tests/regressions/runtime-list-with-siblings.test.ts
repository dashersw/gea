import { describe, it } from 'node:test'
import { KINDS, runScenario, type Scenario } from '../helpers/live-page'

// A list can stand between other elements of its parent. Whatever happens to
// the list, those stay: a list that loses every row takes out its rows only.

const HEAD = '<li class="head">H</li>'
const FOOT = '<li class="foot">F</li>'
const ul = (...rows: string[]) => `<ul>${HEAD}${rows.map((row) => `<li>${row}</li>`).join('')}${FOOT}</ul>`
const rows = () => [1, 2].map((id) => ({ id, name: `r${id}` }))

const scenarios: Scenario[] = [
  {
    name: 'a list of one field of the store',
    state: () => ({ items: rows() }),
    jsx: `<ul><li class="head">H</li>{store.items.map((i) => <li key={i.id}>{i.name}</li>)}<li class="foot">F</li></ul>`,
    first: ul('r1', 'r2'),
    steps: [
      [(s) => (s.store.items = []), ul()],
      [(s) => s.store.items.push({ id: 3, name: 'r3' }), ul('r3')],
      [(s) => s.store.items.unshift({ id: 4, name: 'r4' }), ul('r4', 'r3')],
      [(s) => (s.store.items[1].name = 'y'), ul('r4', 'y')],
      [(s) => (s.store.items[0] = { id: 4, name: 'z' }), ul('z', 'y')],
      [(s) => s.store.items.reverse(), ul('y', 'z')],
      [(s) => (s.store.items = [{ id: 8, name: 'r8' }]), ul('r8')],
      [(s) => (s.store.items.length = 0), ul()],
    ],
  },
  {
    name: 'a list of an array inside an object of the store',
    state: () => ({ a: { b: rows() } }),
    jsx: `<ul><li class="head">H</li>{store.a.b.map((i) => <li key={i.id}>{i.name}</li>)}<li class="foot">F</li></ul>`,
    first: ul('r1', 'r2'),
    steps: [
      [(s) => (s.store.a.b = []), ul()],
      [(s) => (s.store.a.b = [{ id: 3, name: 'r3' }]), ul('r3')],
      [(s) => s.store.a.b.push({ id: 4, name: 'r4' }, { id: 5, name: 'r5' }), ul('r3', 'r4', 'r5')],
      [(s) => (s.store.a.b[1].name = 'x'), ul('r3', 'x', 'r5')],
      [(s) => s.store.a.b.reverse(), ul('r5', 'x', 'r3')],
      [(s) => s.store.a.b.splice(1, 1), ul('r5', 'r3')],
      [
        (s) =>
          (s.store.a.b = [
            { id: 8, name: 'r8' },
            { id: 9, name: 'r9' },
          ]),
        ul('r8', 'r9'),
      ],
      [(s) => (s.store.a.b.length = 0), ul()],
    ],
  },
]

for (const kind of KINDS) {
  describe(`a list between other elements, with ${kind}`, () => {
    for (const scenario of scenarios) it(scenario.name, () => runScenario(scenario, kind))
  })
}
