import assert from 'node:assert/strict'
import test from 'node:test'
import { transformFile } from '../../src/closure-codegen/transform.ts'
import { parseModule } from '../../src/parse/parser.ts'

// The markup of a template is given to the browser's HTML parser, which moves,
// adds and drops elements by its own rules. The compiler finds its nodes in
// the tree that parser builds, so it emits the markup as that parser leaves
// it. A part the parser does not keep where it is written cannot be found
// again, and the build says so. The embedded target has no HTML parser and
// keeps the markup as written.

const page = (jsx: string) => `import { Component } from '@geajs/core'
  import store from './store'
  export default class App extends Component {
    template() {
      return ${jsx}
    }
  }`

function compile(jsx: string, embedded = false): string {
  const result = transformFile(page(jsx), 'App.tsx', { embedded })
  assert.ok(result.changed)
  parseModule(result.code)
  return result.code
}

/** The markup of the templates in `code`, as written in its string literals. */
const markupIn = (code: string) =>
  [...code.matchAll(/"((?:[^"\\]|\\.)*<(?:[^"\\]|\\.)*)"/g)].map((match) => JSON.parse(`"${match[1]}"`) as string)

const rebuilt: [name: string, jsx: string, markup: string][] = [
  [
    'rows directly in a table',
    `<table><tr><td>{store.x}</td></tr></table>`,
    '<table><tbody><tr><td>0</td></tr></tbody></table>',
  ],
  [
    'rows after the head of a table',
    `<table><thead><tr><th>h</th></tr></thead><tr><td>{store.x}</td></tr></table>`,
    '<table><thead><tr><th>h</th></tr></thead><tbody><tr><td>0</td></tr></tbody></table>',
  ],
  [
    'a column directly in a table',
    `<table><caption>{store.x}</caption><col /><tr><td>y</td></tr></table>`,
    '<table><caption>0</caption><colgroup><col></colgroup><tbody><tr><td>y</td></tr></tbody></table>',
  ],
  [
    'a value directly in a table',
    `<table>{store.x}<tr><td>x</td></tr></table>`,
    '<table><!--0--><tbody><tr><td>x</td></tr></tbody></table>',
  ],
  ['a block element in a paragraph', `<div><p>one<div>{store.x}</div></p></div>`, '<div><p>one</p><div>0</div></div>'],
  ['an item in an item', `<ul><li>one<li>{store.x}</li></li></ul>`, '<ul><li>one</li><li>0</li></ul>'],
  ['a form in a form', `<form><form><input value={store.x} /></form></form>`, '<form><input></form>'],
]

for (const [name, jsx, markup] of rebuilt) {
  test(`the markup of ${name} is emitted as the parser builds it`, () => {
    assert.ok(markupIn(compile(jsx)).includes(markup), markupIn(compile(jsx)).join('\n'))
  })
  test(`the embedded target keeps ${name} as written`, () => {
    const markup = markupIn(compile(jsx, true)).join('\n')
    if (!jsx.includes('tbody')) assert.doesNotMatch(markup, /<tbody>|<colgroup>/)
  })
}

const notKept: Record<string, string> = {
  'an element in a select that a select cannot hold': `<select><div>{store.x}</div></select>`,
  'a link in a link': `<a href="/a"><a href="/b">{store.x}</a></a>`,
  'a button in a button': `<button><button>{store.x}</button></button>`,
  'a table row outside a table': `<div><tr><td>{store.x}</td></tr></div>`,
}

for (const [name, jsx] of Object.entries(notKept)) {
  test(`${name} fails the build`, () => {
    assert.throws(() => compile(jsx), /An HTML parser does not keep this part of the template where it is written/)
  })
  test(`${name} compiles for the embedded target`, () => {
    compile(jsx, true)
  })
}

test('a template the parser leaves alone is emitted as written', () => {
  assert.ok(
    // As written, without the end tags the parser adds by itself.
    markupIn(compile(`<table><tbody><tr><td>{store.x}</td></tr></tbody></table>`)).includes('<table><tbody><tr><td>0'),
  )
  assert.ok(
    markupIn(
      compile(`<select><option>{store.x}</option><optgroup label="g"><option>b</option></optgroup></select>`),
    ).includes('<select><option>0</option><optgroup label=g><option>b</option></optgroup></select>'),
  )
})

test('static text is escaped, so the parser reads it as text', () => {
  assert.ok(markupIn(compile(`<p>a &lt; b &amp; c {store.x}</p>`)).includes('<p>a &lt; b &amp; c <!--0-->'))
  // The embedded target builds its nodes from the text as it is.
  assert.ok(markupIn(compile(`<p>a &lt; b &amp; c {store.x}</p>`, true)).includes('<p>a < b & c <!--0-->'))
})
