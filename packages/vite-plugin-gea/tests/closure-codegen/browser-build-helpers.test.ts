import assert from 'node:assert/strict'
import test from 'node:test'
import { transformFile } from '../../src/closure-codegen/transform.ts'
import { parseModule } from '../../src/parse/parser.ts'

// What a browser build is compiled to where a browser needs more than the
// attribute or the plain read: the state of a control, a handler that
// follows the store, a row read through an object of the row, a ref that
// lets go of its element. The embedded target is compiled as before.

const page = (jsx: string) => `import { Component } from '@geajs/core'
  import store from './store'
  export default class App extends Component {
    template() {
      return ${jsx}
    }
  }`

function compile(jsx: string, embedded = false): { code: string; helpers: string[] } {
  const result = transformFile(page(jsx), 'App.tsx', { embedded })
  assert.ok(result.changed)
  parseModule(result.code)
  const helpers = (result.code.match(/import \{([^}]*)\} from "virtual:gea-compiler-runtime"/)?.[1] ?? '')
    .split(',')
    .map((name) => name.trim())
    .filter(Boolean)
  return { code: result.code.replace(/\s+/g, ' '), helpers }
}

const cases: Array<{ name: string; jsx: string; browser: string[]; embedded: string[] }> = [
  {
    name: 'a row read through an object of the row',
    jsx: `<ul>{store.items.map((i) => <li key={i.id} title={i.owner.name}>{i.owner.name}</li>)}</ul>`,
    // Each row follows its object: the list of the runtime that makes what a row reads through.
    browser: ['readItem', 'itemRows'],
    embedded: [],
  },
  {
    name: 'the value of an input in a row',
    jsx: `<ul>{store.items.map((i) => <li key={i.id}><input value={i.note} /></li>)}</ul>`,
    browser: ['rowValue'],
    embedded: [],
  },
  {
    name: 'a handler chosen by the state',
    jsx: `<button click={store.on ? () => store.n++ : () => store.n--}>a</button>`,
    browser: ['reactiveHandler', 'delegateOn'],
    embedded: ['delegateEvent'],
  },
  {
    name: 'the state of a control',
    jsx: `<div><input type="checkbox" checked={store.on} /><video muted={store.on} /></div>`,
    browser: ['reactiveState'],
    embedded: ['reactiveBoolAttr'],
  },
  {
    name: 'a select that takes several values',
    jsx: `<select multiple value={store.multi}><option value="a">a</option></select>`,
    browser: ['reactiveSelectValue'],
    embedded: ['reactiveValueRead'],
  },
]

const browserOnly = ['rowValue', 'reactiveHandler', 'reactiveState', 'reactiveSelectValue']

for (const { name, jsx, browser, embedded } of cases) {
  test(`${name}: a browser build`, () => {
    const { helpers } = compile(jsx)
    for (const helper of browser) assert.ok(helpers.includes(helper), `${helper} in ${helpers}`)
  })
  test(`${name}: the embedded target is compiled as before`, () => {
    const { helpers } = compile(jsx, true)
    for (const helper of embedded) assert.ok(helpers.includes(helper), `${helper} in ${helpers}`)
    for (const helper of browserOnly) assert.ok(!helpers.includes(helper), `${helper} in ${helpers}`)
  })
}

test('a row read through an object of the row is a binding that follows each object on the way', () => {
  const { code } = compile(`<ul>{store.items.map((i) => <li key={i.id}>{i.owner.address.city}</li>)}</ul>`)
  // Read as it is written: a write to `city`, to `address` or to `owner` runs it again,
  // and the error of a missing object names what could not be read.
  assert.match(
    code,
    /reactiveTextValue\(marker\d+, d, this, \(\) => readItem\(__geaItemObservable\)\.owner\.address\.city\)/,
  )
})

test('a field of the row itself is written by the list, with no binding of its own', () => {
  const { code, helpers } = compile(`<ul>{store.items.map((i) => <li key={i.id}>{i.name}</li>)}</ul>`)
  assert.ok(!helpers.includes('readItem'))
  assert.match(code, /const __v = item\.name;/)
})

test('a ref in a branch lets go of its element when the branch goes, in a browser build', () => {
  const jsx = `<div>{store.show && <input ref={this.field} />}</div>`
  assert.match(compile(jsx).code, /if \(this\.field === el0\) this\.field = null;/)
  assert.doesNotMatch(compile(jsx, true).code, /this\.field = null/)
})
