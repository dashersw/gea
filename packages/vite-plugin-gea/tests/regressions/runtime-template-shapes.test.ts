import { describe, it } from 'node:test'
import { KINDS, runScenario, type Members, type Scenario } from '../helpers/live-page'

// Template shapes the compiler has no special case for: any value as a child,
// any callback given to `map`, any markup the browser's parser rearranges, and
// form controls. Each runs on the three stores, and after every change the
// page must equal a first render of the same state.

const state = () => ({
  items: [
    { id: 1, name: 'a', off: false, uid: 1, type: 'x' },
    { id: 2, name: 'b', off: false, uid: 2, type: 'sep' },
    { id: 3, name: 'c', off: true, uid: 9, type: 'x' },
  ] as any[],
  users: [
    { id: 1, name: 'Ann' },
    { id: 2, name: 'Bob' },
  ],
  on: false,
  n: 0,
  msg: 'hello',
  ids: ['p', 'q'],
  byId: { p: { title: 'P' }, q: { title: 'Q' } } as Record<string, { title: string }>,
  a: true,
  b: 'b0',
  c: 'c0',
  key: 'x',
  dict: { x: 'x0', y: 'y0' } as Record<string, string>,
})

const li = (...rows: string[]) => rows.map((row) => `<li>${row}</li>`).join('')
const ul = (...rows: string[]) => `<ul>${li(...rows)}</ul>`

// What a getter, a method, a function and a computed key show, and a class.
const hidden = (value: string, entry: string) =>
  `<div><p>${value}</p><b>${value}</b><i>${value}</i><u>${entry}</u><s class="${value}">x</s></div>`

// A list that is a whole branch sits in one element that takes no box.
const branch = (...rows: string[]) => `<ul><span>${li(...rows)}</span></ul>`

const cards = (first: string, second: string) =>
  `<div><section><h1>${first}</h1></section><section><h1>${second}</h1></section></div>`

// What three components show as their children.
const kids = (box: string, plain: string, attribute: string) =>
  `<div><aside>${box}</aside><section>${plain}</section><aside>${attribute}</aside></div>`

// The same rows as joined text, as numbered rows and in a list of a child component.
const order = (...names: string[]) =>
  `<div><p>${names.join('')}</p><ul>${names.map((name, n) => `<li>${n}${name}</li>`).join('')}</ul><ol>${li(...names)}</ol></div>`

/** Exchanges two rows, writing index `first` before index `second`. */
const exchange = (rows: any[], first: number, second: number) => {
  const held = rows[first]
  rows[first] = rows[second]
  rows[second] = held
}

const marked = () => ({
  items: [
    { id: 1, name: 'a', done: false, tags: ['t1'], more: { city: 'c1' } },
    { id: 2, name: 'b', done: true, tags: ['t2'], more: { city: 'c2' } },
    { id: 3, name: 'c', done: false, tags: ['t3'], more: { city: 'c3' } },
  ] as any[],
})
const open = (...tags: string[]) => `<li class="open">${tags.map((tag) => `<em>${tag}</em>`).join('')}</li>`
const done = (name: string) => `<li><span class="done">${name}</span></li>`

// The same rows under a field of the store and under an object in a field.
const twice = () => {
  const rows = () => marked().items.map((item) => ({ ...item, done: true }))
  return { items: rows(), box: { rows: rows() } }
}
const twiceLists = `<div><ul>{store.items.filter((i) => i.done).map((i) => <li key={i.id}>{i.name}{i.more.city}</li>)}</ul><ol>{store.box.rows.map((i) => <li key={i.id}>{i.name}{i.more.city}</li>)}</ol></div>`
const both = (...rows: [name: string, city: string][]) => {
  const body = li(...rows.map(([name, city]) => name + city))
  return `<div><ul>${body}</ul><ol>${body}</ol></div>`
}
/** The same write to the rows of the field and to the rows of the object. */
const toBoth = (s: Record<string, any>, write: (holder: any, key: string) => void) => {
  write(s.store, 'items')
  write(s.store.box, 'rows')
}

// A row that shows its city while done and its tags while not.
const cond = (...rows: [name: string, shown: string, done: boolean][]) =>
  ul(...rows.map(([name, shown, isDone]) => name + (isDone ? `<b>${shown}</b>` : `<i>${shown}</i>`)))

const derived: Members = (Base) =>
  class extends Base {
    get open() {
      return this.items.filter((i: any) => !i.done)
    }
    get sorted() {
      return [...this.items].sort((a: any, b: any) => (a.name < b.name ? 1 : -1))
    }
  }
// What two getters give, as rows, as rows of two kinds, as text and as links.
const viaGetters = (open: string[], sorted: string[]) =>
  `<div>${ul(...open)}<ol>${li(...open)}</ol><p>${open.join('')}</p><nav>${sorted.map((name) => `<a>${name}</a>`).join('')}</nav></div>`

const content: Scenario[] = [
  {
    name: 'the index and the array, as arguments of a map callback',
    state,
    jsx: `<ul>{store.items.map((i, n, all) => <li key={i.id}>{i.name} {n + 1}/{all.length}</li>)}</ul>`,
    first: ul('a 1/3', 'b 2/3', 'c 3/3'),
    steps: [
      [(s) => s.store.items.push({ id: 4, name: 'd' }), ul('a 1/4', 'b 2/4', 'c 3/4', 'd 4/4')],
      [(s) => s.store.items.splice(0, 1), ul('b 1/3', 'c 2/3', 'd 3/3')],
      [(s) => (s.store.items[0].name = 'B'), ul('B 1/3', 'c 2/3', 'd 3/3')],
      [(s) => (s.store.items = [{ id: 9, name: 'z' }]), ul('z 1/1')],
    ],
  },
  {
    name: 'a row that is an element or nothing, by a field of its item',
    state,
    jsx: `<ul>{store.items.map((i) => i.off ? null : <li key={i.id}>{i.name}</li>)}</ul>`,
    first: ul('a', 'b'),
    steps: [
      [(s) => (s.store.items[0].off = true), ul('b')],
      [(s) => (s.store.items[0].off = false), ul('a', 'b')],
      [(s) => (s.store.items[2].off = false), ul('a', 'b', 'c')],
      [(s) => (s.store.items[2].name = 'C'), ul('a', 'b', 'C')],
      [(s) => s.store.items.push({ id: 4, name: 'd', off: false }), ul('a', 'b', 'C', 'd')],
      [(s) => s.store.items.reverse(), ul('d', 'C', 'b', 'a')],
      [(s) => (s.store.items[0].off = true), ul('C', 'b', 'a')],
      [(s) => s.store.items.splice(1, 1), ul('b', 'a')],
    ],
  },
  {
    name: 'a row behind a condition on its item',
    state,
    jsx: `<ul>{store.items.map((i) => !i.off && <li key={i.id}>{i.name}</li>)}</ul>`,
    first: ul('a', 'b'),
    steps: [
      [(s) => (s.store.items[0].off = true), ul('b')],
      [(s) => (s.store.items[0].off = false), ul('a', 'b')],
      [(s) => (s.store.items[2].off = false), ul('a', 'b', 'c')],
      [(s) => s.store.items.reverse(), ul('c', 'b', 'a')],
    ],
  },
  {
    name: 'strings returned from map',
    state,
    jsx: `<div><p>{store.items.map((i) => i.name)}</p><b>{store.items.map((i) => i.name + ', ')}</b></div>`,
    first: '<div><p>abc</p><b>a, b, c, </b></div>',
    steps: [
      [(s) => s.store.items.push({ id: 4, name: 'd' }), '<div><p>abcd</p><b>a, b, c, d, </b></div>'],
      [(s) => (s.store.items[0].name = 'A'), '<div><p>Abcd</p><b>A, b, c, d, </b></div>'],
      [(s) => s.store.items.splice(1, 1), '<div><p>Acd</p><b>A, c, d, </b></div>'],
      [(s) => (s.store.items = []), '<div><p></p><b></b></div>'],
      [(s) => s.store.items.push({ id: 5, name: 'e' }), '<div><p>e</p><b>e, </b></div>'],
    ],
  },
  {
    name: 'an element under a condition, passed as a prop',
    state,
    pre: `class Card extends Component { template() { return <section><h1>{this.props.header}</h1></section> } }`,
    jsx: `<div><Card header={store.on && <b>{store.msg}</b>} /><Card header={store.on ? <i>on</i> : <u>{store.msg}</u>} /></div>`,
    first: cards('', '<u>hello</u>'),
    steps: [
      [(s) => (s.store.on = true), cards('<b>hello</b>', '<i>on</i>')],
      [(s) => (s.store.msg = 'changed'), cards('<b>changed</b>', '<i>on</i>')],
      [(s) => (s.store.on = false), cards('', '<u>changed</u>')],
      [(s) => (s.store.msg = 'again'), cards('', '<u>again</u>')],
      [(s) => (s.store.on = true), cards('<b>again</b>', '<i>on</i>')],
    ],
  },
  {
    name: 'a branch that is an expression, not an element',
    state,
    pre: `const nameOf = (i: any) => i.name`,
    jsx: `<div><p>{store.on ? <b>yes</b> : store.msg.toUpperCase()}</p><p>{store.on ? <b>yes</b> : store.items.map((i) => i.name)}</p><p>{store.on ? store.items.map(nameOf) : <i>off</i>}</p></div>`,
    first: '<div><p>HELLO</p><p><span>abc</span></p><p><i>off</i></p></div>',
    steps: [
      [(s) => (s.store.msg = 'two'), '<div><p>TWO</p><p><span>abc</span></p><p><i>off</i></p></div>'],
      [(s) => (s.store.items[0].name = 'A'), '<div><p>TWO</p><p><span>Abc</span></p><p><i>off</i></p></div>'],
      [(s) => (s.store.on = true), '<div><p><b>yes</b></p><p><b>yes</b></p><p>Abc</p></div>'],
      [(s) => s.store.items.push({ id: 7, name: 'g' }), '<div><p><b>yes</b></p><p><b>yes</b></p><p>Abcg</p></div>'],
      [(s) => (s.store.on = false), '<div><p>TWO</p><p><span>Abcg</span></p><p><i>off</i></p></div>'],
      [(s) => (s.store.msg = 'four'), '<div><p>FOUR</p><p><span>Abcg</span></p><p><i>off</i></p></div>'],
    ],
  },
  {
    name: 'a row whose body returns early',
    state,
    jsx: `<ul>{store.items.map((i) => { const u = store.users.find((x) => x.id === i.uid); if (!u) return null; return <li key={i.id}>{i.name}: {u.name}</li> })}</ul>`,
    first: ul('a: Ann', 'b: Bob'),
    steps: [
      [(s) => (s.store.users[0].name = 'Anna'), ul('a: Anna', 'b: Bob')],
      [(s) => s.store.users.push({ id: 9, name: 'Zed' }), ul('a: Anna', 'b: Bob', 'c: Zed')],
      [(s) => (s.store.items[0].uid = 2), ul('a: Bob', 'b: Bob', 'c: Zed')],
      [(s) => s.store.users.splice(1, 1), ul('c: Zed')],
      [(s) => (s.store.items[0].uid = 1), ul('a: Anna', 'c: Zed')],
    ],
  },
  {
    name: 'a row looked up by its key in another field',
    state,
    jsx: `<ul>{store.ids.map((id) => store.byId[id] ? <li key={id}>{store.byId[id].title}</li> : null)}</ul>`,
    first: ul('P', 'Q'),
    steps: [
      [(s) => (s.store.byId.p.title = 'P2'), ul('P2', 'Q')],
      [(s) => delete s.store.byId.q, ul('P2')],
      [(s) => (s.store.byId.q = { title: 'Q2' }), ul('P2', 'Q2')],
      [(s) => s.store.ids.push('r'), ul('P2', 'Q2')],
      [(s) => (s.store.byId.r = { title: 'R' }), ul('P2', 'Q2', 'R')],
      [(s) => s.store.ids.reverse(), ul('R', 'Q2', 'P2')],
    ],
  },
  {
    name: 'a row that is one of two elements',
    state,
    jsx: `<div>{store.items.map((i, n) => i.type === 'sep' ? <hr key={'s' + n} /> : <a key={i.id}>{i.name}</a>)}</div>`,
    first: '<div><a>a</a><hr><a>c</a></div>',
    steps: [
      [(s) => (s.store.items[0].type = 'sep'), '<div><hr><hr><a>c</a></div>'],
      [(s) => (s.store.items[1].type = 'x'), '<div><hr><a>b</a><a>c</a></div>'],
      [(s) => (s.store.items[1].name = 'B'), '<div><hr><a>B</a><a>c</a></div>'],
      [(s) => s.store.items.reverse(), '<div><a>c</a><a>B</a><hr></div>'],
    ],
  },
  {
    name: 'a map callback declared elsewhere',
    state,
    pre: `const row = (i: any) => i.name + ';'`,
    jsx: `<ul>{store.items.map(row)}</ul>`,
    first: '<ul>a;b;c;</ul>',
    steps: [
      [(s) => s.store.items.push({ id: 4, name: 'd' }), '<ul>a;b;c;d;</ul>'],
      [(s) => (s.store.items[0].name = 'A'), '<ul>A;b;c;d;</ul>'],
      [(s) => s.store.items.splice(1, 1), '<ul>A;c;d;</ul>'],
    ],
  },
  {
    name: 'a list under a condition, with a callback that has a body',
    state,
    jsx: `<ul>{store.on && store.items.map((i) => { const label = i.name.toUpperCase(); return <li key={i.id}>{label}</li> })}</ul>`,
    first: '<ul></ul>',
    steps: [
      [(s) => (s.store.on = true), branch('A', 'B', 'C')],
      [(s) => (s.store.items[0].name = 'q'), branch('Q', 'B', 'C')],
      [(s) => s.store.items.push({ id: 4, name: 'd' }), branch('Q', 'B', 'C', 'D')],
      [(s) => (s.store.on = false), '<ul></ul>'],
      [(s) => (s.store.on = true), branch('Q', 'B', 'C', 'D')],
    ],
  },
  {
    name: 'text that a function builds from the store',
    state,
    pre: `const label = (s: any) => s.msg + '!'\nconst parts = (s: any) => s.items.map((i: any) => i.name)`,
    jsx: `<div><p>{label(store)}</p><b>{parts(store)}</b></div>`,
    first: '<div><p>hello!</p><b>abc</b></div>',
    steps: [
      [(s) => (s.store.msg = 'two'), '<div><p>two!</p><b>abc</b></div>'],
      [(s) => (s.store.items[0].name = 'A'), '<div><p>two!</p><b>Abc</b></div>'],
      [(s) => s.store.items.push({ id: 4, name: 'd' }), '<div><p>two!</p><b>Abcd</b></div>'],
      [(s) => (s.store.items = []), '<div><p>two!</p><b></b></div>'],
    ],
  },
  {
    // A branch the first runs did not take is taken later: the fields it
    // reads are followed from then on, however often the other one ran.
    name: 'a branch hidden in a getter, a method, a function and a computed key',
    state,
    members: (Base) =>
      class extends Base {
        get picked() {
          return this.a ? this.b : this.c
        }
        pick() {
          return this.a ? this.b : this.c
        }
      },
    pre: `const choose = (s: any) => (s.a ? s.b : s.c)`,
    jsx: `<div><p>{store.picked}</p><b>{store.pick()}</b><i>{choose(store)}</i><u>{store.dict[store.key]}</u><s class={store.pick()}>x</s></div>`,
    first: hidden('b0', 'x0'),
    steps: [
      [(s) => (s.store.b = 'b1'), hidden('b1', 'x0')],
      [(s) => (s.store.b = 'b2'), hidden('b2', 'x0')],
      [(s) => (s.store.b = 'b3'), hidden('b3', 'x0')],
      [(s) => (s.store.dict.x = 'x1'), hidden('b3', 'x1')],
      [(s) => (s.store.dict.x = 'x2'), hidden('b3', 'x2')],
      [(s) => (s.store.dict.x = 'x3'), hidden('b3', 'x3')],
      [(s) => (s.store.a = false), hidden('c0', 'x3')],
      [(s) => (s.store.c = 'c1'), hidden('c1', 'x3')],
      [(s) => (s.store.c = 'c2'), hidden('c2', 'x3')],
      [(s) => (s.store.key = 'y'), hidden('c2', 'y0')],
      [(s) => (s.store.dict.y = 'y1'), hidden('c2', 'y1')],
      [(s) => (s.store.a = true), hidden('b3', 'y1')],
      [(s) => (s.store.b = 'b4'), hidden('b4', 'y1')],
    ],
  },
  {
    name: 'a condition as the children of a component',
    state,
    pre: `class Box extends Component { template() { return <aside>{this.props.children}</aside> } }
function Plain({ children }: any) { return <section>{children}</section> }`,
    jsx: `<div><Box>{store.on ? <b>{store.msg}</b> : <i>off</i>}</Box><Plain>{store.on && <u>{store.msg}</u>}</Plain><Box children={store.on ? <b>yes</b> : <i>no</i>} /></div>`,
    first: kids('<i>off</i>', '', '<i>no</i>'),
    steps: [
      [(s) => (s.store.on = true), kids('<b>hello</b>', '<u>hello</u>', '<b>yes</b>')],
      [(s) => (s.store.msg = 'changed'), kids('<b>changed</b>', '<u>changed</u>', '<b>yes</b>')],
      [(s) => (s.store.on = false), kids('<i>off</i>', '', '<i>no</i>')],
      [(s) => (s.store.msg = 'again'), kids('<i>off</i>', '', '<i>no</i>')],
      [(s) => (s.store.on = true), kids('<b>again</b>', '<u>again</u>', '<b>yes</b>')],
    ],
  },
  {
    // A list moves the two rows it shows whichever of them was written first.
    name: 'two rows exchanged, the later one written first',
    state,
    pre: `class Rows extends Component { template() { return <ol>{this.props.rows.map((r) => <li key={r.id}>{r.name}</li>)}</ol> } }`,
    jsx: `<div><p>{store.items.map((i) => i.name)}</p><ul>{store.items.map((i, n) => <li key={i.id}>{n}{i.name}</li>)}</ul><Rows rows={store.items} /></div>`,
    first: order('a', 'b', 'c'),
    steps: [
      [(s) => exchange(s.store.items, 2, 0), order('c', 'b', 'a')],
      [(s) => exchange(s.store.items, 1, 0), order('b', 'c', 'a')],
      [(s) => exchange(s.store.items, 1, 2), order('b', 'a', 'c')],
      [(s) => exchange(s.store.items, 0, 2), order('c', 'a', 'b')],
    ],
  },
  {
    // A new array of the same length says nothing about the order of its rows.
    name: 'the same rows in a new array, after a write below one of them',
    state: marked,
    jsx: `<ul>{store.items.map((i) => i.done ? <li key={i.id}><span class={{ done: i.done }}>{i.name}</span></li> : <li key={i.id} class="open">{i.tags.map((t) => <em key={t}>{t}</em>)}</li>)}</ul>`,
    first: `<ul>${open('t1')}${done('b')}${open('t3')}</ul>`,
    steps: [
      [(s) => (s.store.items[1].more.city = 'blue'), `<ul>${open('t1')}${done('b')}${open('t3')}</ul>`],
      [(s) => (s.store.items = [...s.store.items].reverse()), `<ul>${open('t3')}${done('b')}${open('t1')}</ul>`],
      [(s) => s.store.items[0].tags.push('new'), `<ul>${open('t3', 'new')}${done('b')}${open('t1')}</ul>`],
      [
        (s) =>
          (s.store.items = s.store.items.map((i: any) =>
            i.id === 1 ? { id: 1, name: 'A', done: true, tags: ['t1'], more: { city: 'c1' } } : i,
          )),
        `<ul>${open('t3', 'new')}${done('b')}${done('A')}</ul>`,
      ],
      [
        (s) => (s.store.items = [s.store.items[2], s.store.items[0], s.store.items[1]]),
        `<ul>${done('A')}${open('t3', 'new')}${done('b')}</ul>`,
      ],
      [(s) => (s.store.items[1].done = true), `<ul>${done('A')}${done('c')}${done('b')}</ul>`],
    ],
  },
  {
    // Two rows change places and a third is written, in one update.
    name: 'a row written while two others change places',
    state: twice,
    jsx: twiceLists,
    first: both(['a', 'c1'], ['b', 'c2'], ['c', 'c3']),
    steps: [
      [
        (s) =>
          toBoth(s, (holder, key) => {
            for (const row of holder[key]) row.name += '!'
            holder[key] = [...holder[key]].reverse()
          }),
        both(['c!', 'c3'], ['b!', 'c2'], ['a!', 'c1']),
      ],
      [
        (s) =>
          toBoth(s, (holder, key) => {
            holder[key][1].more.city = 'mid'
            exchange(holder[key], 0, 2)
          }),
        both(['a!', 'c1'], ['b!', 'mid'], ['c!', 'c3']),
      ],
      [
        (s) =>
          toBoth(s, (holder, key) => {
            holder[key][1].name = 'B'
            holder[key] = [holder[key][2], holder[key][1], holder[key][0]]
          }),
        both(['c!', 'c3'], ['B', 'mid'], ['a!', 'c1']),
      ],
    ],
  },
  {
    // A row that was updated, or added later, keeps following the store in
    // the condition inside it.
    name: 'a condition in a row, after the row was updated and in a row added later',
    state: marked,
    jsx: `<ul>{store.items.map((i) => <li key={i.id}>{i.name}{i.done ? <b>{i.more.city}</b> : <i>{i.tags.join(',')}</i>}</li>)}</ul>`,
    first: cond(['a', 't1', false], ['b', 'c2', true], ['c', 't3', false]),
    steps: [
      [(s) => (s.store.items[0].name = 'p'), cond(['p', 't1', false], ['b', 'c2', true], ['c', 't3', false])],
      [(s) => (s.store.items[0].done = true), cond(['p', 'c1', true], ['b', 'c2', true], ['c', 't3', false])],
      [(s) => (s.store.items[0].more.city = 'c!'), cond(['p', 'c!', true], ['b', 'c2', true], ['c', 't3', false])],
      [(s) => s.store.items[0].tags.push('t!'), cond(['p', 'c!', true], ['b', 'c2', true], ['c', 't3', false])],
      [(s) => (s.store.items[0].done = false), cond(['p', 't1,t!', false], ['b', 'c2', true], ['c', 't3', false])],
      [
        (s) => s.store.items.push({ id: 4, name: 'd', done: false, tags: ['t4'], more: { city: 'c4' } }),
        cond(['p', 't1,t!', false], ['b', 'c2', true], ['c', 't3', false], ['d', 't4', false]),
      ],
      [
        (s) => (s.store.items[3].done = true),
        cond(['p', 't1,t!', false], ['b', 'c2', true], ['c', 't3', false], ['d', 'c4', true]),
      ],
      [
        (s) => (s.store.items[3].more.city = 'late'),
        cond(['p', 't1,t!', false], ['b', 'c2', true], ['c', 't3', false], ['d', 'late', true]),
      ],
      [
        (s) => {
          s.store.items[3].done = false
          s.store.items[3].tags.push('x')
        },
        cond(['p', 't1,t!', false], ['b', 'c2', true], ['c', 't3', false], ['d', 't4,x', false]),
      ],
    ],
  },
  {
    // What says where rows went in or out of the field says nothing of the
    // array a getter builds from it.
    name: 'lists over getters, after rows went in and out of the field they read',
    state: marked,
    members: derived,
    jsx: `<div><ul>{store.open.map((i) => <li key={i.id}>{i.name}</li>)}</ul><ol>{store.open.map((i) => i.tags.length ? <li key={i.id}>{i.name}</li> : <li key={i.id} class="bare">{i.name}</li>)}</ol><p>{store.open.map((i) => i.name).join('')}</p><nav>{store.sorted.map((i) => <a key={i.id}>{i.name}</a>)}</nav></div>`,
    first: viaGetters(['a', 'c'], ['c', 'b', 'a']),
    steps: [
      [(s) => s.store.items.splice(0, 1), viaGetters(['c'], ['c', 'b'])],
      [
        (s) => s.store.items.push({ id: 4, name: 'd', done: false, tags: ['t4'], more: { city: 'c4' } }),
        viaGetters(['c', 'd'], ['d', 'c', 'b']),
      ],
      [
        (s) => s.store.items.unshift({ id: 5, name: 'e', done: false, tags: ['t5'], more: { city: 'c5' } }),
        viaGetters(['e', 'c', 'd'], ['e', 'd', 'c', 'b']),
      ],
      [(s) => s.store.items.pop(), viaGetters(['e', 'c'], ['e', 'c', 'b'])],
      [(s) => (s.store.items[1].done = false), viaGetters(['e', 'b', 'c'], ['e', 'c', 'b'])],
      [(s) => s.store.items.shift(), viaGetters(['b', 'c'], ['c', 'b'])],
      [(s) => s.store.items.reverse(), viaGetters(['c', 'b'], ['c', 'b'])],
      [(s) => (s.store.items[0].name = 'a2'), viaGetters(['a2', 'b'], ['b', 'a2'])],
    ],
  },
]

// One change that touches everything a template of this group shows.
const all = (s: Record<string, any>) => {
  s.store.on = true
  s.store.n = 5
  s.store.msg = 'changed'
  s.store.items.push({ id: 3, name: 'c' })
  s.store.items[0].name = 'A'
}

const two = () => ({
  on: false,
  n: 0,
  msg: 'hello',
  items: [
    { id: 1, name: 'a' },
    { id: 2, name: 'b' },
  ],
})

// Where the browser's parser puts a node is not always where the template has it.
const placed: [name: string, jsx: string, first: string, after: string][] = [
  [
    'a fragment in an element, with a condition first',
    `<div><>{store.on && <i>on</i>}<b>mid</b></></div>`,
    '<div><b>mid</b></div>',
    '<div><i>on</i><b>mid</b></div>',
  ],
  [
    'a fragment in an element, with text last',
    `<div><><b>mid</b>{store.n}</></div>`,
    '<div><b>mid</b>0</div>',
    '<div><b>mid</b>5</div>',
  ],
  [
    'a fragment and then a sibling',
    `<div><><b>mid</b><i>x</i></><p>{store.n}</p></div>`,
    '<div><b>mid</b><i>x</i><p>0</p></div>',
    '<div><b>mid</b><i>x</i><p>5</p></div>',
  ],
  [
    'a fragment in a fragment',
    `<div><><><u>{store.msg}</u></><b>{store.n}</b></><p>{store.msg}</p></div>`,
    '<div><u>hello</u><b>0</b><p>hello</p></div>',
    '<div><u>changed</u><b>5</b><p>changed</p></div>',
  ],
  ['an empty fragment', `<div><></><p>{store.n}</p></div>`, '<div><p>0</p></div>', '<div><p>5</p></div>'],
  [
    'text on both sides of the text of a fragment',
    `<div>a<>b</>c<i>{store.n}</i></div>`,
    '<div>abc<i>0</i></div>',
    '<div>abc<i>5</i></div>',
  ],
  [
    'a table without a tbody',
    `<table><tr><th>name</th></tr>{store.items.map((i) => <tr key={i.id}><td>{i.name}</td></tr>)}</table>`,
    '<table><tbody><tr><th>name</th></tr><tr><td>a</td></tr><tr><td>b</td></tr></tbody></table>',
    '<table><tbody><tr><th>name</th></tr><tr><td>A</td></tr><tr><td>b</td></tr><tr><td>c</td></tr></tbody></table>',
  ],
  [
    'table rows with text',
    `<table><tr><td>{store.msg}</td><td>{store.n}</td></tr></table>`,
    '<table><tbody><tr><td>hello</td><td>0</td></tr></tbody></table>',
    '<table><tbody><tr><td>changed</td><td>5</td></tr></tbody></table>',
  ],
  [
    'a table with a caption and a column',
    `<table><caption>{store.msg}</caption><col /><tr><td>{store.n}</td></tr></table>`,
    '<table><caption>hello</caption><colgroup><col></colgroup><tbody><tr><td>0</td></tr></tbody></table>',
    '<table><caption>changed</caption><colgroup><col></colgroup><tbody><tr><td>5</td></tr></tbody></table>',
  ],
  [
    'a block element inside a paragraph',
    `<div><p>one<div>{store.msg}</div></p><i>{store.n}</i></div>`,
    '<div><p>one</p><div>hello</div><p></p><i>0</i></div>',
    '<div><p>one</p><div>changed</div><p></p><i>5</i></div>',
  ],
  [
    'text and a binding in a textarea',
    `<div><textarea>a{store.msg}</textarea><i>{store.n}</i></div>`,
    '<div><textarea>ahello</textarea><i>0</i></div> || textarea value="ahello"',
    '<div><textarea>achanged</textarea><i>5</i></div> || textarea value="achanged"',
  ],
  [
    'a style element and an svg title',
    `<div><style>{'.x{color:' + (store.on ? 'red' : 'blue') + '}'}</style><svg><title>t {store.msg}</title></svg></div>`,
    '<div><style>.x{color:blue}</style><svg><title>t hello</title></svg></div>',
    '<div><style>.x{color:red}</style><svg><title>t changed</title></svg></div>',
  ],
  [
    'entities in static text',
    `<div><p>a &lt;b&gt;bold&lt;/b&gt; &amp;amp; c {store.n}</p></div>`,
    '<div><p>a &lt;b&gt;bold&lt;/b&gt; &amp;amp; c 0</p></div>',
    '<div><p>a &lt;b&gt;bold&lt;/b&gt; &amp;amp; c 5</p></div>',
  ],
  [
    'entities in a static textarea',
    `<div><textarea>1 &lt; 2 &amp;amp;</textarea><i>{store.n}</i></div>`,
    '<div><textarea>1 &lt; 2 &amp;amp;</textarea><i>0</i></div> || textarea value="1 < 2 &amp;"',
    '<div><textarea>1 &lt; 2 &amp;amp;</textarea><i>5</i></div> || textarea value="1 < 2 &amp;"',
  ],
  [
    'options with text',
    `<select><option>{store.msg}</option><option>b {store.n}</option></select>`,
    '<select><option>hello</option><option>b 0</option></select> || select value="hello", option true, option false',
    '<select><option>changed</option><option>b 5</option></select> || select value="changed", option true, option false',
  ],
  [
    'a list between two items of a ul',
    `<ul><li>head</li>{store.items.map((i) => <li key={i.id}>{i.name}</li>)}<li>{store.n}</li></ul>`,
    ul('head', 'a', 'b', '0'),
    ul('head', 'A', 'b', 'c', '5'),
  ],
]

for (const [name, jsx, first, after] of placed) {
  content.push({ name, state: two, jsx, first, steps: [[all, after]] })
}

const form = () => ({
  done: false,
  sel: 'b',
  opts: ['a', 'b', 'c'],
  rows: [
    { id: 1, text: 'one', on: false },
    { id: 2, text: 'two', on: true },
  ],
})

const input = (root: Element, index = 0) => root.querySelectorAll('input')[index] as HTMLInputElement

const type = (root: Element, index: number, value: string) => {
  const el = input(root, index)
  el.value = value
  el.dispatchEvent(new Event('input', { bubbles: true }))
}

const choose = (root: Element, value: string) => {
  const el = root.querySelector('select') as HTMLSelectElement
  el.value = value
  el.dispatchEvent(new Event('change', { bubbles: true }))
}

const options = (values: string[]) => values.map((value) => `<option value="${value}">${value}</option>`).join('')
const picked = (values: string[], value: string) =>
  [`select value="${value}"`, ...values.map((each) => `option ${each === value}`)].join(', ')
const select = (values: string[], value: string, shown = value) =>
  `<div><select>${options(values)}</select><b>${shown}</b></div> || ${picked(values, value)}`

const radios = (values: string[], value: string) =>
  `<div>${values.map((each) => `<label><input type="radio" name="k" value="${each}"${each === value ? ' checked=""' : ''}>${each}</label>`).join('')}</div>` +
  ` || ${values.map((each) => `input checked=${each === value}`).join(', ')}`

const edits = (...rows: string[]) =>
  `<ul>${rows.map((row) => `<li><input><b>${row}</b></li>`).join('')}</ul> || ${rows.map((row) => `input value="${row}"`).join(', ')}`

const controls: Scenario[] = [
  {
    // A click sets the property of the control. A later write of the store
    // has to set the property too: the attribute no longer decides.
    name: 'a checkbox, written by the store after a click',
    state: form,
    jsx: `<div><input type="checkbox" checked={store.done} change={(e: any) => (store.done = e.target.checked)} /><b>{String(store.done)}</b></div>`,
    first: '<div><input type="checkbox"><b>false</b></div> || input checked=false',
    steps: [
      [
        (_, root) => input(root).click(),
        '<div><input type="checkbox" checked=""><b>true</b></div> || input checked=true',
      ],
      [(s) => (s.store.done = false), '<div><input type="checkbox"><b>false</b></div> || input checked=false'],
      [(s) => (s.store.done = true), '<div><input type="checkbox" checked=""><b>true</b></div> || input checked=true'],
      [(_, root) => input(root).click(), '<div><input type="checkbox"><b>false</b></div> || input checked=false'],
      [(s) => (s.store.done = true), '<div><input type="checkbox" checked=""><b>true</b></div> || input checked=true'],
    ],
  },
  {
    name: 'radio buttons, one for each entry of a list',
    state: form,
    jsx: `<div>{store.opts.map((o) => <label key={o}><input type="radio" name="k" value={o} checked={store.sel === o} change={() => (store.sel = o)} />{o}</label>)}</div>`,
    first: radios(['a', 'b', 'c'], 'b'),
    steps: [
      [(_, root) => input(root, 2).click(), radios(['a', 'b', 'c'], 'c')],
      [(s) => (s.store.sel = 'a'), radios(['a', 'b', 'c'], 'a')],
      [(_, root) => input(root, 1).click(), radios(['a', 'b', 'c'], 'b')],
      [(s) => s.store.opts.push('d'), radios(['a', 'b', 'c', 'd'], 'b')],
      [(s) => (s.store.sel = 'd'), radios(['a', 'b', 'c', 'd'], 'd')],
    ],
  },
  {
    // The value of a select names one of its options. It is applied again
    // when the options arrive or change.
    name: 'a select whose options come from a list',
    state: form,
    jsx: `<div><select value={store.sel} change={(e: any) => (store.sel = e.target.value)}>{store.opts.map((o) => <option key={o} value={o}>{o}</option>)}</select><b>{store.sel}</b></div>`,
    first: select(['a', 'b', 'c'], 'b'),
    steps: [
      [(s) => (s.store.sel = 'c'), select(['a', 'b', 'c'], 'c')],
      [(_, root) => choose(root, 'a'), select(['a', 'b', 'c'], 'a')],
      [(s) => (s.store.sel = 'z'), select(['a', 'b', 'c'], '', 'z')],
      [(s) => s.store.opts.push('z'), select(['a', 'b', 'c', 'z'], 'z')],
      [(s) => (s.store.opts = ['z', 'a']), select(['z', 'a'], 'z')],
      [(s) => (s.store.sel = 'a'), select(['z', 'a'], 'a')],
    ],
  },
  {
    name: 'an option selected by a binding',
    state: form,
    jsx: `<div><select>{store.opts.map((o) => <option key={o} value={o} selected={store.sel === o}>{o}</option>)}</select></div>`,
    first: `<div><select><option value="a">a</option><option value="b" selected="">b</option><option value="c">c</option></select></div> || ${picked(['a', 'b', 'c'], 'b')}`,
    steps: [
      [
        (s) => (s.store.sel = 'c'),
        `<div><select><option value="a">a</option><option value="b">b</option><option value="c" selected="">c</option></select></div> || ${picked(['a', 'b', 'c'], 'c')}`,
      ],
      [
        (s) => (s.store.sel = 'a'),
        `<div><select><option value="a" selected="">a</option><option value="b">b</option><option value="c">c</option></select></div> || ${picked(['a', 'b', 'c'], 'a')}`,
      ],
    ],
  },
  {
    // The handler of a row is kept when the value of the row's input is too.
    name: 'an input in a row, with a value of the item and a handler',
    state: form,
    jsx: `<ul>{store.rows.map((r) => <li key={r.id}><input value={r.text} input={(e: any) => (r.text = e.target.value)} /><b>{r.text}</b></li>)}</ul>`,
    first: edits('one', 'two'),
    steps: [
      [(_, root) => type(root, 0, 'typed'), edits('typed', 'two')],
      [(s) => (s.store.rows[1].text = 'store'), edits('typed', 'store')],
      [(s) => s.store.rows.reverse(), edits('store', 'typed')],
      [(_, root) => type(root, 1, 'again'), edits('store', 'again')],
      [(s) => s.store.rows.push({ id: 3, text: 'new', on: false }), edits('store', 'again', 'new')],
      [(_, root) => type(root, 2, 'last'), edits('store', 'again', 'last')],
    ],
  },
  {
    name: 'an input whose handler rewrites what was typed',
    state: form,
    jsx: `<ul>{store.rows.map((r) => <li key={r.id}><input value={r.text} input={(e: any) => (r.text = e.target.value.toUpperCase())} /><b>{r.text}</b></li>)}</ul>`,
    first: edits('one', 'two'),
    steps: [
      [(_, root) => type(root, 0, 'loud'), edits('LOUD', 'two')],
      [(_, root) => type(root, 1, 'x'), edits('LOUD', 'X')],
      [(s) => (s.store.rows[0].text = 'quiet'), edits('quiet', 'X')],
    ],
  },
]

for (const kind of KINDS) {
  describe(`any child value, any map callback, with ${kind}`, () => {
    for (const scenario of content) it(scenario.name, () => runScenario(scenario, kind))
  })
  describe(`form controls with ${kind}`, () => {
    for (const scenario of controls) it(scenario.name, () => runScenario(scenario, kind))
  })
}
