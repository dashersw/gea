import assert from 'node:assert/strict'
import test from 'node:test'
import { installDom, flushMicrotasks } from '../../../../tests/helpers/jsdom-setup'
import { transformFile } from '../../src/closure-codegen/transform.ts'
import { parseModule } from '../../src/parse/parser.ts'
import { compileJsxComponent, loadRuntimeModules } from '../helpers/compile'

function component(expression: string): string {
  return `import { Component } from '@geajs/core'
    export default class App extends Component {
      rows = [{ id: 1, label: 'first' }]
      show = true
      template() { return <div>{${expression}}</div> }
    }`
}

function compile(source: string): string {
  const result = transformFile(source, 'App.tsx')
  assert.ok(result.changed)
  parseModule(result.code)
  return result.code
}

const row = '<span key={d.id}>{d.label}</span>'
for (const [path, expression] of Object.entries({
  element: `this.rows.map(d => ${row})`,
  fragment: `this.rows.map(d => <>${row}</>)`,
  block: `this.rows.map(d => { return ${row} })`,
  conditional: `this.rows.map(d => d.id ? ${row} : <b />)`,
  logical: `this.rows.map(d => d.id && ${row})`,
  branch: `this.show && this.rows.map(d => ${row})`,
  nested: `this.show && <section>{this.rows.map(d => ${row})}</section>`,
  children: `<Panel>{this.rows.map(d => ${row})}</Panel>`,
  getter: `this.rows.slice().map(d => ${row})`,
})) {
  test(`row disposer does not shadow d in ${path}`, () => {
    const code = compile(component(expression))
    assert.match(code, /\((?:d|__geaItemObservable), idx, d1\) =>/)
  })
}

for (const index of ['d', 'el', 'item', 'prev']) {
  test(`row and patch parameters stay distinct for index ${index}`, () => {
    const code = compile(component(`this.rows.map((r, ${index}) => <span key={r.id}>{r.label}</span>)`))
    assert.match(code, /\(el, item\) =>/)
  })
}

test('fallback names skip occupied suffixes and protect free references', () => {
  const code = compile(component('this.rows.map(idx => <span key={idx.id}>{d + d1 + idx1 + idx.label}</span>)'))
  assert.match(code, /\(__geaItemObservable, idx2, d2\) =>/)
  assert.match(code, /d \+ d1 \+ idx1/)
  assert.match(code, /d2\.add\(off\)/)
})

test('ordinary row names keep the original signature', () => {
  assert.match(compile(component('this.rows.map(r => <span>{r.id}</span>)')), /\(r, idx, d\) =>/)
})

test('function components share the disposer name with their nested rows', () => {
  const code = compile(`export default function App(props) { return <div>{props.rows.map(d => ${row})}</div> }`)
  assert.match(code, /\((?:d|__geaItemObservable), idx, d1\) =>/)
  assert.match(code, /disposer: d1/)
})

test('renders and updates rows with colliding item and index names', async () => {
  const restore = installDom()
  try {
    const [{ default: Component }] = await loadRuntimeModules('parameter-collisions')
    const App = await compileJsxComponent(
      component('this.rows.map((d, d1) => <span key={d.id}>{d.label}:{d1}</span>)'),
      '/virtual/App.jsx',
      'App',
      { Component },
    )
    const app = new App()
    const root = document.createElement('main')
    document.body.appendChild(root)
    app.render(root)
    await flushMicrotasks()
    assert.equal(root.textContent, 'first:0')
    app.rows = [
      { id: 1, label: 'updated' },
      { id: 2, label: 'second' },
    ]
    await flushMicrotasks()
    assert.equal(root.textContent, 'updated:0second:1')
    app.dispose()
  } finally {
    restore()
  }
})

test('row locals cannot redeclare callback bindings, including inside a map branch', () => {
  for (const prefix of ['', 'this.show && ']) {
    const code = compile(
      component(prefix + 'this.rows.map((root, el0) => <span key={root.id}>{root.label + el0}</span>)'),
    )
    // The conditional branch uses the runtime list. The compiled list
    // tracks the rendered position separately so a move updates the text.
    if (prefix) assert.match(code, /readItem\(__geaItemObservable\)\.label \+ _row\d*/)
    else assert.match(code, /readItem\(__geaItemObservable\)\.label \+ readItem\(_row\d*\)/)
  }
})

test('destructured rows keep the index separate from the generated item', () => {
  const code = compile(component('this.rows.map(({ id, label }, item) => <span key={id}>{label + item}</span>)'))
  assert.match(code, /const __k = item1\.id/)
})

test('a map branch uses the enclosing disposer even when the item is called d', () => {
  const code = compile(component(`this.show && this.rows.map(d => ${row})`))
  assert.match(code, /const __rd = d1\.child\(\)/)
  assert.match(code, /reactiveTextValue\(t\d+, d1, this, \(\) => readItem\(__geaItemObservable\)\.label\)/)
})

test('branch key and row share destructured bindings without shadowing the index', () => {
  const code = compile(
    component('this.show && this.rows.map(({ id, label }, item) => <span key={id}>{label + item}</span>)'),
  )
  assert.match(code, /const __k = item1\.id/)
  assert.match(code, /readItem\(__geaItemObservable\)\.label \+ item/)
})

test('row bindings shadow template aliases only within the callback', () => {
  const code = compile(
    component(`this.rows.map(d => ${row})`).replace('template() {', 'template() { const d = this.show;'),
  )
  assert.doesNotMatch(code, /this\.show\.label/)
  assert.match(code, /d\.label/)
})
