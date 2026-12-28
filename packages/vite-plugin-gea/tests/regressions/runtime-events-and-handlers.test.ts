import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { KINDS, openPage, runScenario, type Scenario } from '../helpers/live-page'

// A handler is an expression like any other: it is read again when what it
// was computed from changes. And every event the browser sends reaches the
// handler written for it, whether it bubbles or not and whatever it is called.
// An event a page makes itself is heard as a listener on the element would
// hear it, with one exception: of a type the browser always sends bubbling
// (`click`, `input`), one made without `bubbles` is not heard.

const click = (root: Element, selector: string) => (root.querySelector(selector) as HTMLElement).click()

const send = (root: Element, selector: string, type: string, bubbles = false) =>
  root.querySelector(selector)!.dispatchEvent(new Event(type, { bubbles }))

const handlers = (n: number) =>
  `<div><button class="a">a</button><button class="b">b</button><button class="k">k</button><ul><li><button class="r">r</button></li></ul><i>${n}</i></div>`

const events = (...log: string[]) =>
  `<div><img class="img"><details class="d"><summary>s</summary></details><input class="p"><span class="o"><b class="in">inner</b></span><p>${log.join()}</p></div> || input value=""`

const heard = ['load', 'error', 'toggle', 'paste', 'dblclick', 'focusin', 'invalid', 'pointerenter', 'input']

const scenarios: Scenario[] = [
  {
    name: 'a handler chosen by the state, read from a field, given to a child and written in a row',
    state: () => ({ on: true, n: 0, handler: null, items: [{ id: 1, up: true }] }),
    pre: `class Child extends Component { template({ onPick }: any) { return <button class="k" click={onPick}>k</button> } }`,
    jsx: `<div><button class="a" click={store.on ? () => store.n++ : () => store.n--}>a</button><button class="b" click={store.handler}>b</button><Child onPick={store.on ? () => (store.n += 5) : () => (store.n -= 5)} /><ul>{store.items.map((i) => <li key={i.id}><button class="r" click={i.up ? () => (store.n += 10) : () => (store.n -= 10)}>r</button></li>)}</ul><i>{store.n}</i></div>`,
    first: handlers(0),
    steps: [
      [(_s, root) => click(root, '.a'), handlers(1)],
      [(s) => (s.store.on = false), handlers(1)],
      [(_s, root) => click(root, '.a'), handlers(0)],
      [(_s, root) => click(root, '.k'), handlers(-5)],
      // No handler yet: nothing happens.
      [(_s, root) => click(root, '.b'), handlers(-5)],
      [(s) => (s.store.handler = () => (s.store.n = 100)), handlers(-5)],
      [(_s, root) => click(root, '.b'), handlers(100)],
      [(_s, root) => click(root, '.r'), handlers(110)],
      [(s) => (s.store.items[0].up = false), handlers(110)],
      [(_s, root) => click(root, '.r'), handlers(100)],
      [(s) => (s.store.handler = null), handlers(100)],
      [(_s, root) => click(root, '.b'), handlers(100)],
    ],
  },
  {
    name: 'events that do not bubble, and names beyond the usual ones',
    state: () => ({ log: [] }),
    jsx: `<div><img class="img" load={() => store.log.push('load')} error={() => store.log.push('error')} /><details class="d" toggle={() => store.log.push('toggle')}><summary>s</summary></details><input class="p" paste={() => store.log.push('paste')} onDoubleClick={() => store.log.push('dblclick')} focusin={() => store.log.push('focusin')} invalid={() => store.log.push('invalid')} pointerenter={() => store.log.push('pointerenter')} input={() => store.log.push('input')} /><span class="o" onThing={() => store.log.push('outer thing')} click={() => store.log.push('outer click')} pointerenter={() => store.log.push('outer pointerenter')}><b class="in" onThing={() => store.log.push('inner thing')} click={() => store.log.push('inner click')}>inner</b></span><p>{store.log.join()}</p></div>`,
    // No handler is left on an element as an attribute holding its source.
    first: events(),
    steps: [
      [
        (_s, root) => {
          send(root, '.img', 'load')
          send(root, '.img', 'error')
        },
        events('load', 'error'),
      ],
      [(_s, root) => send(root, '.d', 'toggle'), events('load', 'error', 'toggle')],
      [
        (_s, root) => {
          for (const type of ['paste', 'dblclick', 'focusin']) send(root, '.p', type, true)
          for (const type of ['invalid', 'pointerenter', 'input']) send(root, '.p', type)
          // An `input` event bubbles when the browser sends it, and that one
          // is heard. The `new Event('input')` above does not, and is not.
          send(root, '.p', 'input', true)
        },
        events(...heard),
      ],
      [
        (_s, root) => {
          // An event of the page's own: at its target when it does not
          // bubble, at every element above it when it does.
          send(root, '.in', 'thing')
          send(root, '.in', 'thing', true)
          send(root, '.o', 'thing')
        },
        events(...heard, 'inner thing', 'inner thing', 'outer thing', 'outer thing'),
      ],
      [
        (_s, root) => {
          send(root, '.in', 'click', true)
          // A click made without `bubbles`: the browser never sends one.
          send(root, '.in', 'click')
          // `pointerenter` is for the element entered, not for those around it.
          send(root, '.in', 'pointerenter')
        },
        events(...heard, 'inner thing', 'inner thing', 'outer thing', 'outer thing', 'inner click', 'outer click'),
      ],
    ],
  },
]

for (const kind of KINDS) {
  describe(`events and handlers in a page, on a ${kind}`, () => {
    for (const scenario of scenarios) {
      it(scenario.name, () => runScenario(scenario, kind))
    }

    it('a call that makes the handler is made once, not on every event', async () => {
      const calls = { made: 0 }
      ;(globalThis as any).__handlerCalls = calls
      const page = await openPage(
        kind,
        {
          pre: `const debounce = (fn: () => void) => { (globalThis as any).__handlerCalls.made++; return fn }`,
          jsx: `<div><button class="c" click={debounce(() => (store.n += 1))}>c</button><i>{store.n}</i></div>`,
        },
        { store: { state: () => ({ n: 0 }) } },
      )
      try {
        assert.equal(calls.made, 1)
        click(page.root, '.c')
        click(page.root, '.c')
        await page.flush()
        assert.equal(page.stores.store.n, 2)
        assert.equal(calls.made, 1)
      } finally {
        page.close()
        delete (globalThis as any).__handlerCalls
      }
    })
  })
}
