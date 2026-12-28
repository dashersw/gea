import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { Component, Store } from '@geajs/core'
import { compileJsxComponent } from '../../vite-plugin-gea/tests/helpers/compile.ts'
import { renderToString } from '../src/render.ts'

// A compiled template finds its nodes by their position in the markup it
// emits, and the compiler emits that markup as an HTML parser builds it. The
// server's DOM has to read the same markup into the same nodes.

class Rows extends Store {
  x = 1
  on = false
  picked = 2
  items = [
    { id: 1, name: 'a', done: false },
    { id: 2, name: 'b', done: true },
  ]
}
const store = new Rows()

let files = 0
async function render(jsx: string): Promise<string> {
  const source = `import { Component } from '@geajs/core'
import store from './store'
export default class App extends Component { template() { return ${jsx} } }`
  const App = await compileJsxComponent(source, `/virtual/SsrTemplate${files++}.tsx`, 'App', { Component, store })
  return renderToString(App)
    .replace(/<!--.*?-->/g, '')
    .replace(/ data-gea[\w-]*="[^"]*"| id="[^"]*"/g, '')
}

describe('compiled templates on the server', () => {
  // Each expected string is what a browser shows for the same component.
  const cases: [string, string, string][] = [
    [
      'rows directly in a table',
      `<table><tr><td>{store.x}</td></tr></table>`,
      '<table><tbody><tr><td>1</td></tr></tbody></table>',
    ],
    [
      'rows after the head of a table',
      `<table><thead><tr><th>h</th></tr></thead><tr><td>{store.x}</td></tr></table>`,
      '<table><thead><tr><th>h</th></tr></thead><tbody><tr><td>1</td></tr></tbody></table>',
    ],
    [
      'a value directly in a table',
      `<table>{store.x}<tr><td>x</td></tr></table>`,
      '<table>1<tbody><tr><td>x</td></tr></tbody></table>',
    ],
    [
      'a column directly in a table',
      `<table><caption>{store.x}</caption><col /><tr><td>y</td></tr></table>`,
      '<table><caption>1</caption><colgroup><col></colgroup><tbody><tr><td>y</td></tr></tbody></table>',
    ],
    [
      'a block element in a paragraph',
      `<div><p>one<div>{store.x}</div></p></div>`,
      '<div><p>one</p><div>1</div></div>',
    ],
    ['an item in an item', `<ul><li>one<li>{store.x}</li></li></ul>`, '<ul><li>one</li><li>1</li></ul>'],
    [
      'a list of rows directly in a table',
      `<table>{store.items.map((i) => <tr key={i.id}><td>{i.name}</td></tr>)}</table>`,
      '<table><tr><td>a</td></tr><tr><td>b</td></tr></table>',
    ],
    [
      'a list of rows after a row of the template',
      `<table><tr><th>h</th></tr>{store.items.map((i) => <tr key={i.id}><td>{i.name}</td></tr>)}</table>`,
      '<table><tbody><tr><th>h</th></tr><tr><td>a</td></tr><tr><td>b</td></tr></tbody></table>',
    ],
    [
      'a condition that is false, and booleans',
      `<p>{store.on && 'yes'}|{store.on}|{!store.on}|{store.x > 0 && 'some'}</p>`,
      '<p>|||some</p>',
    ],
    [
      'a boolean field of a row',
      `<ul>{store.items.map((i) => <li key={i.id}>{i.done}{i.name}{i.done && '!'}</li>)}</ul>`,
      '<ul><li>a</li><li>b!</li></ul>',
    ],
    [
      'a class a row takes from its key',
      `<ul>{store.items.map((i) => <li key={i.id} class={store.picked === i.id ? 'on' : ''}>{i.name}</li>)}</ul>`,
      '<ul><li>a</li><li class="on">b</li></ul>',
    ],
    ['text with character references', `<p>a &lt; b &amp; c {store.x}</p>`, '<p>a &lt; b &amp; c 1</p>'],
    [
      'character references on both sides of a value',
      `<p>&copy; {store.x} &amp; more &gt; <b>{store.x}</b></p>`,
      '<p>© 1 &amp; more &gt; <b>1</b></p>',
    ],
  ]
  for (const [name, jsx, expected] of cases) {
    it(name, async () => assert.equal(await render(jsx), expected))
  }
})

describe('markup read by the server document', () => {
  it('reads text around a character reference as one node, in a template and in an element', () => {
    const template = document.createElement('template')
    template.innerHTML = '<p>a &lt; b &amp; c <!--0--></p>'
    const p = template.content.firstChild!
    assert.equal(p.childNodes.length, 2)
    assert.equal(p.firstChild!.nodeValue, 'a < b & c ')
    assert.equal(p.childNodes[1].nodeType, 8)

    const div = document.createElement('div')
    div.innerHTML = 'one &amp; two<i>x</i>three &gt; four'
    assert.deepEqual(
      [...div.childNodes].map((node) => node.nodeValue ?? node.nodeName),
      ['one & two', 'I', 'three > four'],
    )
  })
})
