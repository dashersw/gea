import assert from 'node:assert/strict'
import test from 'node:test'
import { transformFile } from '../../src/closure-codegen/transform.ts'
import { parseModule } from '../../src/parse/parser.ts'

// What a component is given as children, and what a list gives its rows on
// an update, decide whether the bindings inside them keep following the
// store. The embedded target is compiled as before.

const page = (jsx: string, before = '') => `import { Component } from '@geajs/core'
  import store from './store'
  ${before}
  export default class App extends Component {
    template() {
      return ${jsx}
    }
  }`

function compile(jsx: string, { embedded = false, before = '' } = {}): string {
  const result = transformFile(page(jsx, before), 'App.tsx', { embedded })
  assert.ok(result.changed)
  parseModule(result.code)
  return result.code.replace(/\s+/g, ' ')
}

const Box = `class Box extends Component { template() { return <aside>{this.props.children}</aside> } }`
const children = (code: string) => code.match(/children: .{0,60}/)?.[0] ?? ''

const rebuiltChildren: Record<string, string> = {
  'a condition between two elements': `<Box>{store.on ? <b>yes</b> : <i>no</i>}</Box>`,
  'an element behind a condition': `<Box>{store.on && <b>yes</b>}</Box>`,
  'an expression in the children attribute': `<Box children={store.on && <b>yes</b>} />`,
}

for (const [name, jsx] of Object.entries(rebuiltChildren)) {
  test(`children that are ${name} are built again when what they read changes`, () => {
    assert.match(children(compile(jsx, { before: Box })), /^children: trackedValue\(d, this, d => store\.on/)
  })
  test(`children that are ${name} are compiled as before for the embedded target`, () => {
    assert.doesNotMatch(compile(jsx, { before: Box, embedded: true }), /trackedValue\(/)
  })
}

const plainChildren: Record<string, [jsx: string, start: RegExp]> = {
  text: [`<Box>{store.msg}</Box>`, /^children: \(\) => store\.msg/],
  'a list': [`<Box>{store.items.map((i) => <li key={i.id}>{i.name}</li>)}</Box>`, /^children: \(\) => untrack\(/],
  'an element': [`<Box><b>{store.msg}</b></Box>`, /^children: \(\) => untrack\(/],
}

for (const [name, [jsx, start]] of Object.entries(plainChildren)) {
  test(`children that are ${name} keep their own bindings`, () => {
    const code = compile(jsx, { before: Box })
    assert.match(children(code), start)
    assert.doesNotMatch(code, /trackedValue\(/)
  })
}

// A row with a list or a condition of its own reads its item there. Those
// bindings follow the store only through the item the store hands out.
const followingRows: Record<string, string> = {
  'a condition': `<ul>{store.items.map((i) => <li key={i.id}>{i.name}{i.done ? <b>x</b> : <i>y</i>}</li>)}</ul>`,
  'a list': `<ul>{store.items.map((i) => <li key={i.id}>{i.tags.map((t) => <em key={t}>{t}</em>)}</li>)}</ul>`,
}

// The list of the runtime reads the array through the store at every update,
// so its rows are the items the store hands out.
test('rows with a condition of their own are shown by the list of the runtime', () => {
  const code = compile(followingRows['a condition'])
  assert.match(
    code,
    /keyedListSimple\(\{ container: anchor0\.parentNode, anchor: anchor0, disposer: d, root: store, path: \["items"\]/,
  )
  assert.doesNotMatch(code, /__kl_|\b(?:fieldRows|storeRows|itemRows)\(/)
})

// Every binding of such a row follows the item itself. The list is told
// when the array has other rows or another order, and takes the array as
// the store hands it out: nothing that is written to a row tells the list.
test('rows that show their item only through bindings of their own leave the list out of what is written to a row', () => {
  const code = compile(followingRows['a list'])
  // The list of the runtime whose rows follow their item: it marks no row.
  // What such a row shows can be any node, so the rows that come go in together.
  assert.match(code, /itemRows\(root, null, store, "items", \(i, \w+\) => i\.id, __ki_L\d+, d, 0, 0, rowsTogether\)/)
  assert.doesNotMatch(code, /__kl_|\b(?:fieldRows|storeRows)\(/)
})

test('rows without bindings of their own are shown by the list of the runtime', () => {
  const code = compile(`<ul>{store.items.map((i, n) => <li key={i.id}>{n}{i.name}</li>)}</ul>`)
  assert.match(
    code,
    /keyedListSimple\(\{ container: anchor0\.parentNode, anchor: anchor0, disposer: d, root: store, path: \["items"\]/,
  )
  assert.doesNotMatch(code, /__kl_|\b(?:fieldRows|storeRows|itemRows)\(/)
})

for (const [name, jsx] of Object.entries({
  ...followingRows,
  'an index': `<ul>{store.items.map((i, n) => <li key={i.id}>{n}{i.name}</li>)}</ul>`,
})) {
  test(`the embedded target observes rows with ${name} with two arguments`, () => {
    const code = compile(jsx, { embedded: true })
    assert.doesNotMatch(code, /subscribeRows\(__kl_root/)
    assert.match(
      code,
      /const off = __kl_root\.observe\("items", \(_value, changes\) => \{ __kl_reconcile\(__kl_resolve\(\), changes\);(?: [^}]*)? \}\);/,
    )
  })
}
