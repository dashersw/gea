import { describe, it } from 'node:test'
import { KINDS, runScenario, type Members, type Scenario } from '../helpers/live-page'

// A store hands out one value for an object, wherever the page gets it: in a
// list row, in the props of a child, from a getter, in a handler, in another
// store. So the page can compare two of them, and can look a row up in its
// array by the value it was given. Each scenario runs on the three stores,
// and after every change the page must equal a first render of the same
// state.

const state = () => ({
  items: [
    { id: 1, name: 'a' },
    { id: 2, name: 'b' },
    { id: 3, name: 'c' },
  ] as any[],
  picked: null as any,
})

const ul = (rows: string[], rest = '') => `<div><ul>${rows.map((row) => `<li>${row}</li>`).join('')}</ul>${rest}</div>`
// A row that is a component stands in an element of its own.
const kids = (rows: string[], rest = '') =>
  `<div><ul>${rows.map((row) => `<span><li>${row}</li></span>`).join('')}</ul>${rest}</div>`

// Two lists of a child component, one after the other.
const both = (first: string[], second: string[]) =>
  `<div>${[first, second].map((rows) => `<ol>${rows.map((row) => `<li>${row}</li>`).join('')}</ol>`).join('')}</div>`

const getters: Members = (Base) => {
  class WithGetters extends Base {
    get all() {
      return this.items
    }
    get odd() {
      return this.items.filter((i: any) => i.id % 2)
    }
  }
  return WithGetters
}

const click = (root: Element, selector: string, index: number) =>
  (root.querySelectorAll(selector)[index] as HTMLElement).click()

const scenarios: Scenario[] = [
  {
    name: 'a row of a list is found in its array',
    state,
    jsx: `<div><ul>{store.items.map((i) => <li key={i.id}>{store.items.indexOf(i)}:{i.name}</li>)}</ul></div>`,
    first: ul(['0:a', '1:b', '2:c']),
    steps: [
      [(s) => s.store.items.reverse(), ul(['0:c', '1:b', '2:a'])],
      [(s) => s.store.items.push({ id: 4, name: 'd' }), ul(['0:c', '1:b', '2:a', '3:d'])],
      [(s) => s.store.items.splice(s.store.items.indexOf(s.store.items[1]), 1), ul(['0:c', '1:a', '2:d'])],
    ],
  },
  {
    name: 'the row a class child was given is found in its array',
    state,
    pre: `class Row extends Component {
      template() {
        return (
          <li click={() => store.items.splice(store.items.indexOf(this.props.item), 1)}>
            {store.items.indexOf(this.props.item)}:{this.props.item.name}:{String(this.props.item === store.picked)}
          </li>
        )
      }
    }`,
    jsx: `<div><ul>{store.items.map((i) => <Row key={i.id} item={i} />)}</ul></div>`,
    first: kids(['0:a:false', '1:b:false', '2:c:false']),
    steps: [
      [(s) => (s.store.picked = s.store.items[1]), kids(['0:a:false', '1:b:true', '2:c:false'])],
      [(s) => (s.store.picked.name = 'B'), kids(['0:a:false', '1:B:true', '2:c:false'])],
      [(_s, root) => click(root, 'li', 0), kids(['0:B:true', '1:c:false'])],
      [(_s, root) => click(root, 'li', 1), kids(['0:B:true'])],
    ],
  },
  {
    name: 'the row a function child was given is found in its array',
    state,
    pre: `function Line({ item }) {
      return <li click={() => (store.picked = item)}>{store.items.indexOf(item)}:{item.name}</li>
    }`,
    jsx: `<div><ul>{store.items.map((i) => <Line key={i.id} item={i} />)}</ul><p>{store.items.indexOf(store.picked)}</p></div>`,
    first: kids(['0:a', '1:b', '2:c'], '<p>-1</p>'),
    steps: [
      [(_s, root) => click(root, 'li', 2), kids(['0:a', '1:b', '2:c'], '<p>2</p>')],
      [(s) => s.store.items.shift(), kids(['0:b', '1:c'], '<p>1</p>')],
      [(s) => (s.store.picked.name = 'C'), kids(['0:b', '1:C'], '<p>1</p>')],
    ],
  },
  {
    name: 'a row of a list over a getter is the row of the field it comes from',
    state,
    members: getters,
    jsx: `<div><ul>{store.odd.map((i) => <li key={i.id} click={() => (store.picked = i)}>{store.items.indexOf(i)}:{i.name}</li>)}</ul><p>{String(store.picked === store.items[2])}</p></div>`,
    first: ul(['0:a', '2:c'], '<p>false</p>'),
    steps: [
      [(_s, root) => click(root, 'li', 1), ul(['0:a', '2:c'], '<p>true</p>')],
      [(s) => (s.store.picked.name = 'C'), ul(['0:a', '2:C'], '<p>true</p>')],
      [(s) => (s.store.items[0].name = 'A'), ul(['0:A', '2:C'], '<p>true</p>')],
      [(s) => s.store.items.shift(), ul(['1:C'], '<p>false</p>')],
    ],
  },
  {
    name: 'a row of a list over a getter that returns the array itself',
    state,
    members: getters,
    jsx: `<div><ul>{store.all.map((i) => <li key={i.id}>{store.items.indexOf(i)}:{i.name}:{String(store.all === store.items)}</li>)}</ul></div>`,
    first: ul(['0:a:true', '1:b:true', '2:c:true']),
    steps: [
      [(s) => (s.store.all[1].name = 'B'), ul(['0:a:true', '1:B:true', '2:c:true'])],
      [(s) => s.store.all.push({ id: 4, name: 'd' }), ul(['0:a:true', '1:B:true', '2:c:true', '3:d:true'])],
      [(s) => s.store.items.splice(0, 1), ul(['0:B:true', '1:c:true', '2:d:true'])],
    ],
  },
  {
    name: 'a row that a second store holds is the same value there',
    stores: { store: { state }, other: { state: () => ({ editing: null as any }) } },
    jsx: `<div><ul>{store.items.map((i) => <li key={i.id} click={() => (other.editing = i)}>{i.name}</li>)}</ul><p>{store.items.indexOf(other.editing)}:{other.editing?.name}</p></div>`,
    first: ul(['a', 'b', 'c'], '<p>-1:</p>'),
    steps: [
      [(_s, root) => click(root, 'li', 1), ul(['a', 'b', 'c'], '<p>1:b</p>')],
      [(s) => (s.other.editing.name = 'B'), ul(['a', 'B', 'c'], '<p>1:B</p>')],
      [(s) => (s.store.items[1].name = 'B2'), ul(['a', 'B2', 'c'], '<p>1:B2</p>')],
      [(s) => s.store.items.unshift({ id: 0, name: 'z' }), ul(['z', 'a', 'B2', 'c'], '<p>2:B2</p>')],
    ],
  },
  {
    // The list that keeps the key must keep its row: the other list, which
    // comes to show the new object, makes one of its own.
    name: 'a row replaced under its key, in two child lists of one component class',
    state,
    members: getters,
    pre: `class Rows extends Component { template() { return <ol>{this.props.rows.map((r) => <li key={r.id}>{r.name}</li>)}</ol> } }`,
    jsx: `<div><Rows rows={store.odd} /><Rows rows={store.all} /></div>`,
    first: both(['a', 'c'], ['a', 'b', 'c']),
    steps: [
      [(s) => (s.store.items[1] = { id: 5, name: 'e' }), both(['a', 'e', 'c'], ['a', 'e', 'c'])],
      [(s) => (s.store.items[1] = { id: 4, name: 'd' }), both(['a', 'c'], ['a', 'd', 'c'])],
      [(s) => (s.store.items[0] = { id: 7, name: 'g' }), both(['g', 'c'], ['g', 'd', 'c'])],
      [(s) => (s.store.items[2] = { ...s.store.items[2], name: 'c2' }), both(['g', 'c2'], ['g', 'd', 'c2'])],
    ],
  },
]

for (const kind of KINDS) {
  describe(`one value for an object on the page, with ${kind}`, () => {
    for (const scenario of scenarios) it(scenario.name, () => runScenario(scenario, kind))
  })
}
