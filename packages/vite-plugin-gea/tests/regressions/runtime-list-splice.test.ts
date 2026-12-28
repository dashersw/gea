import { describe, it } from 'node:test'
import { KINDS, runScenario, type Scenario } from '../helpers/live-page'

// `splice` can take rows out, put rows in, or both, and can count its start
// from the end. A list shows the array as it is afterwards in each case.

const state = () => ({ items: [1, 2, 3, 4, 5].map((id) => ({ id, name: `r${id}` })) })
const ul = (...rows: string[]) => `<ul>${rows.map((row) => `<li>${row}</li>`).join('')}</ul>`

const scenarios: Scenario[] = [
  {
    name: 'a splice that takes out more rows than it puts in',
    state,
    jsx: `<ul>{store.items.map((i) => <li key={i.id}>{i.name}</li>)}</ul>`,
    first: ul('r1', 'r2', 'r3', 'r4', 'r5'),
    steps: [
      [(s) => s.store.items.splice(1, 2, { id: 9, name: 'x' }), ul('r1', 'x', 'r4', 'r5')],
      [(s) => s.store.items.splice(-2, 1), ul('r1', 'x', 'r5')],
      [(s) => s.store.items.splice(0, 3, { id: 10, name: 'y' }, { id: 11, name: 'z' }), ul('y', 'z')],
      [(s) => s.store.items.splice(1), ul('y')],
      [(s) => s.store.items.splice(0, 0, { id: 12, name: 'w' }), ul('w', 'y')],
      [(s) => s.store.items.splice(-1), ul('w')],
    ],
  },
]

for (const kind of KINDS) {
  describe(`splice on a list, with ${kind}`, () => {
    for (const scenario of scenarios) it(scenario.name, () => runScenario(scenario, kind))
  })
}
