/**
 * Coverage for the runtime JSX 'h' factory.
 */
import assert from 'node:assert/strict'
import { describe, it, beforeEach, afterEach } from 'node:test'
import { JSDOM } from 'jsdom'
import { h } from '../src/h'
import { Fragment, jsx } from '../src/jsx-runtime'

const GEA_FRAGMENT_HTML_PREFIX = '<!--gea-fragment-->'

let restore: () => void
function installDom() {
  const dom = new JSDOM('<!doctype html><html><body></body></html>')
  const prev: Record<string, any> = {}
  const g: Record<string, any> = {
    document: dom.window.document,
    HTMLElement: dom.window.HTMLElement,
    HTMLTemplateElement: dom.window.HTMLTemplateElement,
    Node: dom.window.Node,
  }
  for (const k in g) {
    prev[k] = (globalThis as any)[k]
    ;(globalThis as any)[k] = g[k]
  }
  restore = () => {
    for (const k in prev) (globalThis as any)[k] = prev[k]
    dom.window.close()
  }
}

describe('h — tag', () => {
  beforeEach(() => installDom())
  afterEach(() => restore())

  it('creates a simple div string', () => {
    assert.equal(h('div', null), '<div></div>')
  })
  it('handles self-closing void elements', () => {
    assert.equal(h('br', null), '<br />')
    assert.equal(h('img', { src: '/x.png' }), '<img src="/x.png" />')
  })
  it('creates element with text child', () => {
    assert.equal(h('p', null, 'hello'), '<p>hello</p>')
  })
  it('escapes text children', () => {
    assert.equal(h('p', null, 'a<b>c'), '<p>a&lt;b&gt;c</p>')
  })
  it('preserves HTML-string children starting with <', () => {
    assert.equal(h('div', null, '<span>s</span>'), '<div><span>s</span></div>')
  })
})

describe('h — props', () => {
  beforeEach(() => installDom())
  afterEach(() => restore())

  it('emits class attribute', () => {
    assert.equal(h('div', { class: 'foo' }), '<div class="foo"></div>')
  })
  it('supports className alias → class', () => {
    assert.equal(h('div', { className: 'foo' }), '<div class="foo"></div>')
  })
  it('escapes attribute values', () => {
    assert.ok(h('a', { href: '/x"y' }).includes('href="/x&quot;y"'))
  })
  it('skips null props', () => {
    assert.equal(h('div', { class: null }), '<div></div>')
  })
  it('skips false props', () => {
    assert.equal(h('div', { hidden: false }), '<div></div>')
  })
  it('emits boolean-true props as bare attributes', () => {
    assert.equal(h('input', { disabled: true }), '<input disabled />')
  })
  it('converts numeric attribute values', () => {
    assert.equal(h('div', { tabindex: 0 }), '<div tabindex="0"></div>')
  })
  it('handles style object with camelCase to kebab-case', () => {
    const s = h('div', { style: { backgroundColor: 'red' } })
    assert.ok(s.includes('background-color:red'))
  })
  it('skips function props (event handlers have no HTML repr)', () => {
    const s = h('button', { onClick: () => {} })
    assert.equal(s, '<button></button>')
  })
  it('skips key prop', () => {
    assert.equal(h('div', { key: 'k' }), '<div></div>')
  })
  it('skips ref prop', () => {
    assert.equal(h('div', { ref: {} }), '<div></div>')
  })
  it('skips children from props object (children come as rest args)', () => {
    assert.equal(h('div', { children: 'ignored' }), '<div></div>')
  })
})

describe('h — children', () => {
  beforeEach(() => installDom())
  afterEach(() => restore())

  it('flattens nested arrays', () => {
    assert.equal(h('ul', null, [[h('li', null, 'a'), h('li', null, 'b')]]), '<ul><li>a</li><li>b</li></ul>')
  })
  it('skips null children', () => {
    assert.equal(h('div', null, null, 'x', null), '<div>x</div>')
  })
  it('skips boolean children', () => {
    assert.equal(h('div', null, true, false, 'x'), '<div>x</div>')
  })
  it('converts numbers to strings', () => {
    assert.equal(h('span', null, 42), '<span>42</span>')
  })
  it('handles multiple text children', () => {
    assert.equal(h('p', null, 'a', 'b', 'c'), '<p>abc</p>')
  })
})

describe('h — component tags', () => {
  beforeEach(() => installDom())
  afterEach(() => restore())

  it('instantiates component class and stringifies via toString', () => {
    class MyComp {
      props: any
      constructor(props: any) {
        this.props = props
      }
      toString() {
        return `<my-comp data="${this.props?.data ?? ''}" />`
      }
    }
    const out = h(MyComp, { data: '42' })
    assert.equal(out, '<my-comp data="42" />')
  })
})


describe('runtime-only Fragment', () => {
  beforeEach(() => installDom())
  afterEach(() => restore())

  it('serializes scalar children to strings', () => {
    assert.equal(Fragment({ children: 'hello' }), `${GEA_FRAGMENT_HTML_PREFIX}hello`)
    assert.equal(Fragment({ children: 42 }), `${GEA_FRAGMENT_HTML_PREFIX}42`)
    assert.equal(Fragment({ children: false }), GEA_FRAGMENT_HTML_PREFIX)
    assert.equal(Fragment({ children: true }), GEA_FRAGMENT_HTML_PREFIX)
    assert.equal(Fragment({ children: null }), GEA_FRAGMENT_HTML_PREFIX)
  })

  it('serializes nested arrays and DOM nodes', () => {
    const element = document.createElement('strong')
    element.textContent = 'bold'
    const text = document.createTextNode('<safe>')
    assert.equal(
      Fragment({ children: ['a', [42, element], text, 'z'] }),
      `${GEA_FRAGMENT_HTML_PREFIX}a42<strong>bold</strong>&lt;safe&gt;z`,
    )
  })
  it('routes JSX Fragments directly and preserves nested markup safely', () => {
    const strong = document.createElement('strong')
    strong.textContent = 'bold'
    const fragment = jsx(Fragment, { children: ['a', strong] })
    assert.equal(fragment, `${GEA_FRAGMENT_HTML_PREFIX}a<strong>bold</strong>`)
    assert.equal(jsx('div', { children: fragment }), '<div>a<strong>bold</strong></div>')
  })

  it('escapes literal text inside Fragments before preserving their HTML', () => {
    const fragment = jsx(Fragment, { children: '<img src=x onerror=alert(1)>' })
    assert.equal(jsx('div', { children: fragment }), '<div>&lt;img src=x onerror=alert(1)&gt;</div>')
  })

  it('does not treat user text that resembles the Fragment marker as trusted HTML', () => {
    const userText = `${GEA_FRAGMENT_HTML_PREFIX}<img src=x onerror=alert(1)>`
    const fragment = jsx(Fragment, { children: userText })
    assert.equal(
      jsx('div', { children: fragment }),
      '<div>&lt;!--gea-fragment--&gt;&lt;img src=x onerror=alert(1)&gt;</div>',
    )
  })

  it('supports nested Fragments without trusting caller-supplied marker strings', () => {
    const strong = document.createElement('strong')
    strong.textContent = 'bold'
    const inner = jsx(Fragment, { children: strong })
    const outer = jsx(Fragment, { children: ['a', inner, 'z'] })
    assert.equal(jsx('div', { children: outer }), '<div>a<strong>bold</strong>z</div>')
  })

  it('keeps retained Fragment output valid after many later Fragments', () => {
    const retainedNode = document.createElement('b')
    retainedNode.textContent = 'retained'
    const retained = Fragment({ children: retainedNode })

    for (let index = 0; index < 1100; index++) {
      Fragment({ children: index })
    }

    assert.equal(jsx('div', { children: retained }), '<div><b>retained</b></div>')
  })

  it('preserves intrinsic JSX elements inside Fragments', () => {
    const element = jsx('strong', { children: 'bold' })
    const fragment = jsx(Fragment, { children: ['before', element, 'after'] })
    assert.equal(jsx('div', { children: fragment }), '<div>before<strong>bold</strong>after</div>')
  })

  it('preserves ordinary textarea and title DOM subtrees in Fragments', () => {
    const form = document.createElement('form')
    const textarea = document.createElement('textarea')
    textarea.textContent = 'hello <world>'
    form.append(textarea)

    const title = document.createElement('title')
    title.textContent = 'page <title>'

    const fragment = Fragment({ children: [form, title] })
    assert.equal(
      jsx('div', { children: fragment }),
      '<div><form><textarea>hello &lt;world&gt;</textarea></form><title>page &lt;title&gt;</title></div>',
    )
  })

  it('escapes raw-text DOM subtrees before reparsing Fragment output', () => {
    const script = document.createElement('script')
    script.textContent = 'const value = "</script><img src=x>"'
    const fragment = Fragment({ children: script })
    assert.equal(
      jsx('div', { children: fragment }),
      '<div>&lt;script&gt;const value = "&lt;/script&gt;&lt;img src=x&gt;"&lt;/script&gt;</div>',
    )
  })

  it('escapes marker-prefixed strings passed directly to h', () => {
    const spoofed = `${GEA_FRAGMENT_HTML_PREFIX}<img src=x onerror=alert(1)>`
    assert.equal(
      h('div', null, spoofed),
      '<div>&lt;!--gea-fragment--&gt;&lt;img src=x onerror=alert(1)&gt;</div>',
    )
  })

})
