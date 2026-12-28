import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { KINDS, openPage, runScenario, type Scenario } from '../helpers/live-page'
import {
  BOOL_ATTRS,
  EMPTY_FOR_TRUE_ATTRS,
  KEEPS_FALSE_ATTRS,
  STATE_PROPERTIES,
} from '../../src/closure-codegen/generator/generator-attrs'
import { ALWAYS_BUBBLES, NEVER_BUBBLES } from '../../src/closure-codegen/emit/emit-event-install'
import { EMPTY_FOR_TRUE, KEEPS_FALSE } from '../../../gea/src/runtime/attr-value'
import { _bubbling, _NON_BUBBLING } from '../../../gea/src/runtime/delegate-dispatch'
import { SPREAD_BOOL_ATTRS, SPREAD_STATE } from '../../../gea/src/runtime/reactive-spread'

// What a value shows as in an attribute, a class, a style or the state of a
// control, on an element of the template, in a list row and through a spread.

const styled = (p: string, b: string, i: string, u: string, em: string, hidden = false) => {
  const style = (text: string) => (text ? ` style="${text}"` : '')
  const display = style(hidden ? 'display: none;' : '')
  return `<div><p${style(p)}>p</p><b${style(b)}>b</b><i${style(i)}>i</i><u${style(u)}>u</u><em${style(em)}>em</em><s${display}>s</s><q${display}>q</q></div>`
}

const options = (...values: string[]) => values.map((value) => `<option value="${value}">${value}</option>`).join('')
const rowInputs = `<ul><li><input><input></li><li><input><input></li></ul>`

const scenarios: Scenario[] = [
  {
    name: 'a class given as several names in one',
    state: () => ({ on: true }),
    jsx: `<div class={{ 'px-2 py-1': store.on, '': store.on, x: true }}><i class={['a', store.on && 'b c', ['d', { 'e f': store.on }]]}>i</i><b class={store.on ? 'one\\ntwo\\tthree' : 'four'}>b</b></div>`,
    first: `<div class="px-2 py-1 x"><i class="a b c d e f">i</i><b class="one three two">b</b></div>`,
    steps: [
      [(s) => (s.store.on = false), `<div class="x"><i class="a d">i</i><b class="four">b</b></div>`],
      [
        (s) => (s.store.on = true),
        `<div class="px-2 py-1 x"><i class="a b c d e f">i</i><b class="one three two">b</b></div>`,
      ],
    ],
  },
  {
    name: 'boolean attributes',
    state: () => ({ on: true }),
    jsx: `<div><video controls={store.on} loop={store.on} muted={store.on} autoplay={false} playsinline={store.on}></video><ol reversed={store.on}><li>x</li></ol><a download={store.on}>a</a><form novalidate={store.on}><input inert={store.on} /></form></div>`,
    first: `<div><video controls="" loop="" muted="" playsinline=""></video><ol reversed=""><li>x</li></ol><a download="">a</a><form novalidate=""><input inert=""></form></div> || input value=""`,
    steps: [
      [
        (s) => (s.store.on = false),
        `<div><video></video><ol><li>x</li></ol><a>a</a><form><input></form></div> || input value=""`,
      ],
      [
        (s) => (s.store.on = true),
        `<div><video controls="" loop="" muted="" playsinline=""></video><ol reversed=""><li>x</li></ol><a download="">a</a><form novalidate=""><input inert=""></form></div> || input value=""`,
      ],
    ],
  },
  {
    name: 'false, true and nothing on ordinary attributes',
    state: () => ({ v: false, n: null }),
    jsx: `<div><a href={store.v} title={store.v} tabindex={store.n} aria-hidden={store.v} data-x={store.v} draggable={store.v}>a</a><img alt={store.v} /><p spellcheck={store.v}>p</p></div>`,
    first: `<div><a aria-hidden="false" data-x="false" draggable="false">a</a><img><p spellcheck="false">p</p></div>`,
    steps: [
      [
        (s) => (s.store.v = 'yes'),
        `<div><a aria-hidden="yes" data-x="yes" draggable="yes" href="yes" title="yes">a</a><img alt="yes"><p spellcheck="yes">p</p></div>`,
      ],
      [
        (s) => (s.store.v = true),
        `<div><a aria-hidden="true" data-x="true" draggable="true" href="true" title="true">a</a><img alt="true"><p spellcheck="true">p</p></div>`,
      ],
      [
        (s) => (s.store.n = 0),
        `<div><a aria-hidden="true" data-x="true" draggable="true" href="true" title="true" tabindex="0">a</a><img alt="true"><p spellcheck="true">p</p></div>`,
      ],
      [
        (s) => {
          s.store.v = false
          s.store.n = undefined
        },
        `<div><a aria-hidden="false" data-x="false" draggable="false">a</a><img><p spellcheck="false">p</p></div>`,
      ],
    ],
  },
  {
    // Not a boolean attribute: `false` turns editing off inside an editable
    // parent, and `plaintext-only` is a value of its own.
    name: 'contenteditable',
    state: () => ({ v: false }),
    jsx: `<div><p contenteditable={store.v}>a</p><p contentEditable={store.v}>b</p><p contenteditable="plaintext-only">c</p></div>`,
    first: `<div><p contenteditable="false">a</p><p contenteditable="false">b</p><p contenteditable="plaintext-only">c</p></div>`,
    steps: [
      [
        (s) => (s.store.v = true),
        `<div><p contenteditable="true">a</p><p contenteditable="true">b</p><p contenteditable="plaintext-only">c</p></div>`,
      ],
      [
        (s) => (s.store.v = 'plaintext-only'),
        `<div><p contenteditable="plaintext-only">a</p><p contenteditable="plaintext-only">b</p><p contenteditable="plaintext-only">c</p></div>`,
      ],
      [(s) => (s.store.v = null), `<div><p>a</p><p>b</p><p contenteditable="plaintext-only">c</p></div>`],
    ],
  },
  {
    name: 'attributes of a row',
    state: () => ({ rows: [{ id: 1, h: false, t: null, k: false, x: true, d: undefined }] }),
    jsx: `<ul>{store.rows.map((r) => <li key={r.id} hidden={r.x}><a href={r.h} title={r.t} data-k={r.k} download={r.d}>r</a></li>)}</ul>`,
    first: `<ul><li hidden=""><a data-k="false">r</a></li></ul>`,
    steps: [
      [
        (s) => Object.assign(s.store.rows[0], { h: '/x', t: 'tip', k: true, x: false, d: true }),
        `<ul><li><a data-k="true" href="/x" title="tip" download="">r</a></li></ul>`,
      ],
      [
        (s) => Object.assign(s.store.rows[0], { h: null, t: undefined, k: false, d: 'file.txt' }),
        `<ul><li><a data-k="false" download="file.txt">r</a></li></ul>`,
      ],
      [
        (s) => s.store.rows.push({ id: 2, h: false, t: 0, k: null, x: false, d: false }),
        `<ul><li><a data-k="false" download="file.txt">r</a></li><li><a title="0">r</a></li></ul>`,
      ],
    ],
  },
  {
    name: 'a select that takes several values',
    state: () => ({ multi: ['b', 'c'], opts: ['a', 'b', 'c'] }),
    jsx: `<select multiple value={store.multi}>{store.opts.map((o) => <option key={o} value={o}>{o}</option>)}</select>`,
    first: `<select multiple="">${options('a', 'b', 'c')}</select> || select value="b", option false, option true, option true`,
    steps: [
      [
        (s) => s.store.multi.push('a'),
        `<select multiple="">${options('a', 'b', 'c')}</select> || select value="a", option true, option true, option true`,
      ],
      [
        (s) => (s.store.multi = ['c']),
        `<select multiple="">${options('a', 'b', 'c')}</select> || select value="c", option false, option false, option true`,
      ],
      [
        (s) => {
          s.store.opts.push('d')
          s.store.multi = ['d', 'a']
        },
        `<select multiple="">${options('a', 'b', 'c', 'd')}</select> || select value="a", option true, option false, option false, option true`,
      ],
      [
        (s) => (s.store.multi = []),
        `<select multiple="">${options('a', 'b', 'c', 'd')}</select> || select value="", option false, option false, option false, option false`,
      ],
    ],
  },
  {
    name: 'the value of an input in a row',
    state: () => ({
      items: [
        { id: 1, owner: { name: 'o1' } },
        { id: 2, owner: { name: 'o2' }, note: 'n2' },
      ],
    }),
    jsx: `<ul>{store.items.map((i) => <li key={i.id}><input value={i.owner.name} /><input value={i.note} /></li>)}</ul>`,
    first: `${rowInputs} || input value="o1", input value="", input value="o2", input value="n2"`,
    steps: [
      [
        (s) => (s.store.items[0].note = 'set'),
        `${rowInputs} || input value="o1", input value="set", input value="o2", input value="n2"`,
      ],
      [
        (s) => {
          s.store.items[0].note = undefined
          s.store.items[1].note = null
        },
        `${rowInputs} || input value="o1", input value="", input value="o2", input value=""`,
      ],
      [
        (s) => (s.store.items[1].note = 0),
        `${rowInputs} || input value="o1", input value="", input value="o2", input value="0"`,
      ],
    ],
  },
  {
    name: 'styles: a shorthand beside a longhand, a value that is not taken, a style that goes away',
    state: () => ({ m: '1px', t: '5px', color: 'red', text: 'color: red; width: 10px', on: true }),
    jsx: `<div><p style={{ margin: store.m, marginTop: store.t }}>p</p><b style={{ marginTop: store.t, margin: store.m }}>b</b><i style={{ width: '3px', color: store.color }}>i</i><u style={store.text}>u</u><em style={{ color: store.on && 'red' }}>em</em><s visible={store.on}>s</s><q {...{ visible: store.on }}>q</q></div>`,
    first: styled(
      'margin: 5px 1px 1px;',
      'margin: 1px;',
      'width: 3px; color: red;',
      'color: red; width: 10px;',
      'color: red;',
    ),
    steps: [
      // The later of the two declarations goes on deciding.
      [
        (s) => (s.store.m = '2px'),
        styled(
          'margin: 5px 2px 2px;',
          'margin: 2px;',
          'width: 3px; color: red;',
          'color: red; width: 10px;',
          'color: red;',
        ),
      ],
      [
        (s) => (s.store.t = '7px'),
        styled(
          'margin: 7px 2px 2px;',
          'margin: 2px;',
          'width: 3px; color: red;',
          'color: red; width: 10px;',
          'color: red;',
        ),
      ],
      // A value the browser does not take leaves no declaration behind.
      [
        (s) => (s.store.color = 'nonsense-color'),
        styled('margin: 7px 2px 2px;', 'margin: 2px;', 'width: 3px;', 'color: red; width: 10px;', 'color: red;'),
      ],
      [
        (s) => (s.store.color = 'blue'),
        styled(
          'margin: 7px 2px 2px;',
          'margin: 2px;',
          'width: 3px; color: blue;',
          'color: red; width: 10px;',
          'color: red;',
        ),
      ],
      [
        (s) => (s.store.text = 'color: 12; width: 20px'),
        styled('margin: 7px 2px 2px;', 'margin: 2px;', 'width: 3px; color: blue;', 'width: 20px;', 'color: red;'),
      ],
      // No declaration left: no `style` attribute left.
      [
        (s) => (s.store.text = null),
        styled('margin: 7px 2px 2px;', 'margin: 2px;', 'width: 3px; color: blue;', '', 'color: red;'),
      ],
      [
        (s) => (s.store.on = false),
        styled('margin: 7px 2px 2px;', 'margin: 2px;', 'width: 3px; color: blue;', '', '', true),
      ],
      [
        (s) => (s.store.on = true),
        styled('margin: 7px 2px 2px;', 'margin: 2px;', 'width: 3px; color: blue;', '', 'color: red;'),
      ],
      [
        (s) => (s.store.text = 'width: 1px'),
        styled('margin: 7px 2px 2px;', 'margin: 2px;', 'width: 3px; color: blue;', 'width: 1px;', 'color: red;'),
      ],
    ],
  },
  {
    // The user changes a control without the spread knowing. What the store
    // says next is what the control shows, as with a binding to it.
    name: 'the state of a control given through a spread',
    state: () => ({ box: { checked: false }, attrs: { muted: true, title: false }, field: { value: 'a' } }),
    jsx: `<div><input class="ck" type="checkbox" {...store.box} /><video {...store.attrs} /><input class="tx" {...store.field} /></div>`,
    first: `<div><input class="ck" type="checkbox"><video muted=""></video><input class="tx"></div> || input checked=false, input value="a"`,
    steps: [
      [
        (s, root) => {
          ;(root.querySelector('.ck') as HTMLInputElement).click()
          s.store.box = { checked: false }
        },
        `<div><input class="ck" type="checkbox"><video muted=""></video><input class="tx"></div> || input checked=false, input value="a"`,
      ],
      [
        (s) => (s.store.box = { checked: true }),
        `<div><input class="ck" type="checkbox" checked=""><video muted=""></video><input class="tx"></div> || input checked=true, input value="a"`,
      ],
      [
        (s) => (s.store.attrs = { muted: false, title: 'T' }),
        `<div><input class="ck" type="checkbox" checked=""><video title="T"></video><input class="tx"></div> || input checked=true, input value="a"`,
      ],
      [
        (s, root) => {
          ;(root.querySelector('.tx') as HTMLInputElement).value = 'typed'
          s.store.field = { value: 'a' }
        },
        `<div><input class="ck" type="checkbox" checked=""><video title="T"></video><input class="tx"></div> || input checked=true, input value="a"`,
      ],
    ],
  },
]

const NAMESPACES: Record<string, string> = {
  'http://www.w3.org/1998/Math/MathML': 'MathML',
  'http://www.w3.org/2000/svg': 'SVG',
  'http://www.w3.org/1999/xhtml': 'HTML',
}

for (const kind of KINDS) {
  describe(`attribute values in a page, on a ${kind}`, () => {
    for (const scenario of scenarios) {
      it(scenario.name, () => runScenario(scenario, kind))
    }

    it('muted is the property of the element, in the template, in a row and through a spread', async () => {
      const page = await openPage(
        kind,
        {
          jsx: `<div><video class="one" muted={store.on} /><video class="spread" {...store.attrs} /><ul>{store.rows.map((r) => <li key={r.id}><video class="row" muted={r.m} /></li>)}</ul></div>`,
        },
        { store: { state: () => ({ on: true, attrs: { muted: true }, rows: [{ id: 1, m: true }] }) } },
      )
      try {
        const muted = () =>
          ['.one', '.spread', '.row'].map((name) => (page.root.querySelector(name) as HTMLVideoElement).muted).join()
        assert.equal(muted(), 'true,true,true')

        page.stores.store.on = false
        page.stores.store.attrs = { muted: false }
        page.stores.store.rows[0].m = false
        await page.flush()
        assert.equal(muted(), 'false,false,false')

        page.stores.store.on = true
        page.stores.store.attrs = { muted: true }
        page.stores.store.rows[0].m = true
        await page.flush()
        assert.equal(muted(), 'true,true,true')
        await page.sameAsFresh('muted again')
      } finally {
        page.close()
      }
    })

    it('MathML and SVG made in a branch and in rows are in their namespace', async () => {
      const page = await openPage(
        kind,
        {
          jsx: `<div><math><mrow>{store.show && <mi>x</mi>}{store.items.map((i) => <mn key={i}>{i}</mn>)}{store.show ? <mfrac><mn>1</mn><mn>2</mn></mfrac> : <mo>+</mo>}</mrow></math><svg>{store.show && <circle r="1" />}{store.items.map((i) => <rect key={i} width={i} />)}<foreignObject>{store.show && <p>html</p>}</foreignObject></svg></div>`,
        },
        { store: { state: () => ({ show: false, items: [1] }) } },
      )
      try {
        const names = () =>
          [...page.root.firstElementChild!.querySelectorAll('*')]
            .map((el) => `${el.localName}:${NAMESPACES[el.namespaceURI ?? '']}`)
            .join(' ')
        assert.equal(names(), 'math:MathML mrow:MathML mn:MathML mo:MathML svg:SVG rect:SVG foreignObject:SVG')

        page.stores.store.show = true
        page.stores.store.items.push(2)
        await page.flush()
        assert.equal(
          names(),
          'math:MathML mrow:MathML mi:MathML mn:MathML mn:MathML mfrac:MathML mn:MathML mn:MathML svg:SVG circle:SVG rect:SVG rect:SVG foreignObject:SVG p:HTML',
        )
        await page.sameAsFresh('shown')

        page.stores.store.show = false
        page.stores.store.items = [5]
        await page.flush()
        assert.equal(names(), 'math:MathML mrow:MathML mn:MathML mo:MathML svg:SVG rect:SVG foreignObject:SVG')
        await page.sameAsFresh('hidden again')
      } finally {
        page.close()
      }
    })
  })
}

describe('the lists the compiler and the runtime both keep', () => {
  const sorted = (names: Iterable<string>) => [...names].sort()

  it('attributes that keep false, and those that true writes without a value', () => {
    assert.deepEqual(sorted(KEEPS_FALSE), sorted(KEEPS_FALSE_ATTRS))
    assert.deepEqual(sorted(EMPTY_FOR_TRUE), sorted(EMPTY_FOR_TRUE_ATTRS))
  })

  it('the event types that never bubble, and those that always do', () => {
    assert.deepEqual(sorted(_NON_BUBBLING), sorted(NEVER_BUBBLES))
    assert.deepEqual(sorted(_bubbling()), sorted(ALWAYS_BUBBLES))
    for (const type of ALWAYS_BUBBLES) assert.ok(!NEVER_BUBBLES.has(type), type)
  })

  it('the state of a control, written as a property', () => {
    assert.deepEqual(sorted(SPREAD_STATE), sorted(STATE_PROPERTIES))
    for (const name of STATE_PROPERTIES) {
      assert.ok(BOOL_ATTRS.has(name), name)
      assert.ok(SPREAD_BOOL_ATTRS.has(name), name)
    }
  })

  it('an attribute that keeps false is not a boolean attribute', () => {
    for (const name of KEEPS_FALSE_ATTRS) assert.ok(!BOOL_ATTRS.has(name), name)
  })
})
