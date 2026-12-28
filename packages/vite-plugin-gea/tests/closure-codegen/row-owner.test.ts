import assert from 'node:assert/strict'
import test from 'node:test'
import { transformFile } from '../../src/closure-codegen/transform.ts'
import { parseModule } from '../../src/parse/parser.ts'

// A row moves to the list of another instance of its component only when it
// reads nothing from the instance that built it. Then the site has one reuse
// map at module scope and its lists own their rows. Every other row stays
// with the list that built it: that list hands no rows over, has no map, and
// disposes of a row as it takes it out.

function compile(source: string): string {
  const result = transformFile(source, 'Column.tsx')
  assert.ok(result.changed)
  parseModule(result.code)
  return result.code
}

function column(callback: string, { locals = '', head = '' } = {}): string {
  return `import { Component } from '@geajs/core'
    import store from './store'
    ${head}
    export default class Column extends Component {
      suffix = '!'
      template({ title, items }) {
        ${locals}
        return <ul>{items.map(${callback})}</ul>
      }
    }`
}

function movesBetweenInstances(code: string): boolean {
  const owns = /ownsRows: true/.test(code)
  // The map of a movable site is declared once, before the class.
  const shared = /__rq_L\d+ = new Map\(\)[\s\S]*class Column/.test(code)
  assert.equal(owns, shared, 'the list owns its rows exactly when the site shares one map')
  // A row with something to clean up gets a disposer of its own, not a child of the component's.
  if (owns) assert.match(code, /const __rd = (?:createDisposer\(\)|NOOP_DISPOSER)/)
  else assert.doesNotMatch(code, /const __rd = createDisposer\(\)|__rq_|_rescue|keyedList\(/)
  return owns
}

const stays: Record<string, string> = {
  'a prop': column('(it) => <li key={it.id}>{it.name}@{title}</li>'),
  'a field of the component': column('(it) => <li key={it.id}>{it.name}{this.suffix}</li>'),
  'a local of the template': column('(it) => <li key={it.id}>{label(it.name)}</li>', {
    locals: 'const label = (name) => name + title',
  }),
  'a handler declared in the template': column('(it) => <li key={it.id} click={() => pick(it.id)}>{it.name}</li>', {
    locals: 'const pick = (id) => store.pick(id, title)',
  }),
  'a prop in a handler': column('(it) => <li key={it.id} click={() => store.pick(it.id, title)}>{it.name}</li>'),
  'a prop in a key': column('(it) => <li key={title + it.id}>{it.name}</li>'),
  'a prop in a nested list': column(
    '(it) => <li key={it.id}>{it.tags.map((tag) => <b key={tag}>{tag}{title}</b>)}</li>',
  ),
  'a component in the row': column('(it) => <Card key={it.id} name={it.name} />', {
    head: 'function Card({ name }) { return <li>{name}</li> }',
  }),
  'a ref': column('(it) => <li key={it.id} ref={(el) => store.keep(el)}>{it.name}</li>'),
  'a prop beside a block that declares the same name': column(
    '(it) => { if (it.id) { const title = it.name; store.pick(title) } return <li key={it.id}>{title}</li> }',
  ),
  'a top-level name that the template declares again': column('(it) => <li key={it.id}>{store.label(it)}</li>', {
    locals: 'const store = this.props.local',
  }),
  'a prop of a function component': `import store from './store'
    export default function Column({ title, items }) {
      return <ul>{items.map((it) => <li key={it.id}>{it.name}@{title}</li>)}</ul>
    }`,
}

const moves: Record<string, string> = {
  'only the item': column('(it) => <li key={it.id}>{it.name}</li>'),
  'the item and its index': column('(it, i) => <li key={it.id}>{i}: {it.name}</li>'),
  'a destructured item': column('({ id, name = "none" }) => <li key={id}>{name}</li>'),
  'an imported store': column('(it) => <li key={it.id} click={() => store.pick(it.id)}>{store.label(it)}</li>'),
  'a function of the module': column('(it) => <li key={it.id}>{format(it.name)}</li>', {
    head: 'function format(name) { return name.trim() }',
  }),
  globals: column('(it) => <li key={it.id}>{String(Math.round(it.size))}</li>'),
  'a local of its own with the name of a prop': column(
    '(it) => { const title = it.name; return <li key={it.id}>{title}</li> }',
  ),
  'a parameter of its own handler with the name of a prop': column(
    '(it) => <li key={it.id} click={(title) => store.pick(it.id, title)}>{it.name}</li>',
  ),
  'a nested list over the item': column('(it) => <li key={it.id}>{it.tags.map((tag) => <b key={tag}>{tag}</b>)}</li>'),
  'a condition on the item': column('(it) => <li key={it.id}>{it.done && <b>done</b>}</li>'),
}

for (const [what, source] of Object.entries(stays)) {
  test(`a row that reads ${what} stays with the component that built it`, () => {
    assert.equal(movesBetweenInstances(compile(source)), false)
  })
}

for (const [what, source] of Object.entries(moves)) {
  test(`a row that reads ${what} can move to another instance`, () => {
    assert.equal(movesBetweenInstances(compile(source)), true)
  })
}

test('a list inside a row hands no rows over', () => {
  const code = compile(column('(it) => <li key={it.id}>{it.tags.map((tag) => <b key={tag}>{tag}</b>)}</li>'))
  // The outer site shares one map. The inner list has none.
  assert.match(code, /__rq_L1 = new Map\(\)[\s\S]*class Column/)
  assert.doesNotMatch(code, /__rq_L0/)
  assert.equal(code.match(/ownsRows: true/g)?.length, 1)
  assert.equal(code.match(/_rescue\(/g)?.length, 1)
  assert.match(code, /keyedListSimple\(\{[\s\S]*keyedList\(\{/)
})

test('a conditional list follows the same rule', () => {
  const free = compile(
    column('(it) => <li key={it.id}>{it.name}</li>').replace('items.map', 'items.length && items.map'),
  )
  assert.match(free, /ownsRows: true/)
  assert.match(free, /const __rd = createDisposer\(\)/)
  assert.match(free, /__rq_L0 = new Map\(\)[\s\S]*class Column/)

  const bound = compile(
    column('(it) => <li key={it.id}>{it.name}@{title}</li>').replace('items.map', 'items.length && items.map'),
  )
  assert.doesNotMatch(bound, /ownsRows|createDisposer|__rq_|_rescue|keyedList\(/)
  assert.match(bound, /keyedListSimple\(\{/)
})

test('a list over a store field has no reuse map', () => {
  const code = compile(`import { Component } from '@geajs/core'
    import store from './store'
    export default class App extends Component {
      template() { return <ul>{store.items.map((it) => <li key={it.id}>{it.name}</li>)}</ul> }
    }`)
  assert.doesNotMatch(code, /__rq_|ownsRows|_rescue/)
})
