import { describe, it } from 'node:test'
import { KINDS, runScenario, type Scenario } from '../helpers/live-page'

// `true`, `false`, `null` and `undefined` show nothing as a child, wherever
// the value comes from: a field, a condition, a row, a prop, the children of
// a component. A number shows, 0 included, and so does a string, the word
// "false" included.

const state = () => ({
  on: false as any,
  n: 0,
  msg: 'hi',
  items: [
    { id: 1, name: 'a', done: false as any, more: { ok: true as any } },
    { id: 2, name: 'b', done: true as any, more: { ok: false as any } },
  ],
})

const ul = (...rows: string[]) => `<ul>${rows.map((row) => `<li>${row}</li>`).join('')}</ul>`

const pre = `
function Badge({ text }: any) { return <b>{text}</b> }
class Tag extends Component { template({ text }: any) { return <i>{text}</i> } }
function Card({ children }: any) { return <section>{children}</section> }
function Pill({ label, on }: any) { return <u>{label}{on}</u> }
const isOn = (s: any) => s.on
`

const scenarios: Scenario[] = [
  {
    name: 'a condition and a text',
    state,
    jsx: `<p>{store.on && 'yes'}</p>`,
    first: `<p></p>`,
    steps: [
      [(s) => (s.store.on = true), `<p>yes</p>`],
      [(s) => (s.store.on = false), `<p></p>`],
    ],
  },
  {
    name: 'a field that holds a boolean',
    state,
    jsx: `<p>{store.on}</p>`,
    first: `<p></p>`,
    steps: [
      [(s) => (s.store.on = true), `<p></p>`],
      [(s) => (s.store.on = 'text'), `<p>text</p>`],
      [(s) => (s.store.on = 0), `<p>0</p>`],
      [(s) => (s.store.on = false), `<p></p>`],
      [(s) => (s.store.on = null), `<p></p>`],
    ],
  },
  {
    name: 'a negation, a comparison and a number',
    state,
    jsx: `<p>{!store.on}|{store.n > 2}|{store.n}|{store.n && 'some'}</p>`,
    first: `<p>||0|0</p>`,
    steps: [
      [(s) => (s.store.n = 3), `<p>||3|some</p>`],
      [(s) => (s.store.on = true), `<p>||3|some</p>`],
    ],
  },
  {
    name: 'either a boolean or a text',
    state,
    jsx: `<p>{store.on || 'no'}</p>`,
    first: `<p>no</p>`,
    steps: [
      [(s) => (s.store.on = true), `<p></p>`],
      [(s) => (s.store.on = 'so'), `<p>so</p>`],
    ],
  },
  {
    name: 'a choice with a boolean on one side',
    state,
    jsx: `<p>{store.n > 1 ? true : store.msg}</p>`,
    first: `<p>hi</p>`,
    steps: [
      [(s) => (s.store.n = 2), `<p></p>`],
      [(s) => (s.store.n = 0), `<p>hi</p>`],
    ],
  },
  {
    name: 'values written in the template',
    state,
    jsx: `<p>{true}{false}{null}{undefined}{0}{''}{store.msg}</p>`,
    first: `<p>0hi</p>`,
    steps: [[(s) => (s.store.msg = 'yo'), `<p>0yo</p>`]],
  },
  {
    name: 'a boolean beside other text',
    state,
    jsx: `<p>a{store.on}b{store.on && 'c'}</p>`,
    first: `<p>ab</p>`,
    steps: [
      [(s) => (s.store.on = true), `<p>abc</p>`],
      [(s) => (s.store.on = false), `<p>ab</p>`],
    ],
  },
  {
    name: 'a boolean field of a row',
    state,
    jsx: `<ul>{store.items.map((i) => <li key={i.id}>{i.done}</li>)}</ul>`,
    first: ul('', ''),
    steps: [
      [(s) => (s.store.items[0].done = true), ul('', '')],
      [(s) => (s.store.items[0].done = 'x'), ul('x', '')],
      [(s) => s.store.items.push({ id: 3, name: 'c', done: true, more: { ok: true } }), ul('x', '', '')],
      [(s) => (s.store.items[0].done = false), ul('', '', '')],
    ],
  },
  {
    name: 'a condition in a row',
    state,
    jsx: `<ul>{store.items.map((i) => <li key={i.id}>{i.name}{i.done && '!'}</li>)}</ul>`,
    first: ul('a', 'b!'),
    steps: [
      [(s) => (s.store.items[0].done = true), ul('a!', 'b!')],
      [(s) => (s.store.items[1].done = false), ul('a!', 'b')],
    ],
  },
  {
    name: 'a boolean below a row, and the number of a row',
    state,
    jsx: `<ul>{store.items.map((i, n) => <li key={i.id}>{i.more.ok}{n > 0}{n}</li>)}</ul>`,
    first: ul('0', '1'),
    steps: [
      [(s) => (s.store.items[0].more.ok = 'k'), ul('k0', '1')],
      [(s) => (s.store.items[1].more.ok = true), ul('k0', '1')],
    ],
  },
  {
    name: 'rows that are booleans',
    state,
    jsx: `<p>{store.items.map((i) => i.done)}</p>`,
    first: `<p></p>`,
    steps: [
      [(s) => (s.store.items[0].done = 'x'), `<p>x</p>`],
      [(s) => (s.store.items[1].done = false), `<p>x</p>`],
    ],
  },
  {
    name: 'a boolean given to a component',
    state,
    pre,
    jsx: `<div><Badge text={store.on} /><Tag text={store.on && 'yes'} /><Tag text={store.on} /></div>`,
    first: `<div><b></b><i></i><i></i></div>`,
    steps: [
      [(s) => (s.store.on = true), `<div><b></b><i>yes</i><i></i></div>`],
      [(s) => (s.store.on = 'x'), `<div><b>x</b><i>yes</i><i>x</i></div>`],
      [(s) => (s.store.on = false), `<div><b></b><i></i><i></i></div>`],
    ],
  },
  {
    name: 'values written at a component that is used with nothing else',
    state,
    pre,
    jsx: `<div><Pill label="x" on={true} /><Pill label="y" on={false} /><Pill label="z" on /><Pill label={7} /><p>{store.msg}</p></div>`,
    first: `<div><u>x</u><u>y</u><u>z</u><u>7</u><p>hi</p></div>`,
    steps: [[(s) => (s.store.msg = 'yo'), `<div><u>x</u><u>y</u><u>z</u><u>7</u><p>yo</p></div>`]],
  },
  {
    name: 'a component in a row that is given a boolean',
    state,
    pre,
    jsx: `<ul>{store.items.map((i) => <li key={i.id}><Badge text={i.done} /><Tag text={i.done && i.name} /></li>)}</ul>`,
    first: ul('<b></b><i></i>', '<b></b><i>b</i>'),
    steps: [
      [(s) => (s.store.items[0].done = true), ul('<b></b><i>a</i>', '<b></b><i>b</i>')],
      [(s) => (s.store.items[1].done = 'so'), ul('<b></b><i>a</i>', '<b>so</b><i>b</i>')],
    ],
  },
  {
    name: 'a boolean as the children of a component',
    state,
    pre,
    jsx: `<div><Card>{store.on}</Card><Card>{store.on && 'yes'}</Card></div>`,
    first: `<div><section></section><section></section></div>`,
    steps: [
      [(s) => (s.store.on = true), `<div><section></section><section>yes</section></div>`],
      [(s) => (s.store.on = false), `<div><section></section><section></section></div>`],
    ],
  },
  {
    name: 'what a getter and a function give',
    state,
    pre,
    members: (Base) =>
      class extends Base {
        get big() {
          return this.n > 2
        }
      },
    jsx: `<p>{store.big}|{isOn(store)}|{store.items.some((i) => i.done)}</p>`,
    first: `<p>||</p>`,
    steps: [
      [(s) => (s.store.n = 3), `<p>||</p>`],
      [(s) => (s.store.on = 'on'), `<p>|on|</p>`],
    ],
  },
  {
    name: 'a branch that is a boolean',
    state,
    jsx: `<p>{store.msg === 'hi' ? store.on : <b>x</b>}</p>`,
    first: `<p></p>`,
    steps: [
      [(s) => (s.store.on = true), `<p></p>`],
      [(s) => (s.store.msg = 'yo'), `<p><b>x</b></p>`],
      [(s) => (s.store.msg = 'hi'), `<p></p>`],
    ],
  },
  {
    name: 'the word false as a text',
    state,
    jsx: `<p>{String(store.on)}|{\`\${store.on}\`}|{'' + store.on}</p>`,
    first: `<p>false|false|false</p>`,
    steps: [[(s) => (s.store.on = true), `<p>true|true|true</p>`]],
  },
]

for (const kind of KINDS) {
  describe(`booleans as children show nothing, with ${kind}`, () => {
    for (const scenario of scenarios) it(scenario.name, () => runScenario(scenario, kind))
  })
}
