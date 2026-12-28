import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { KINDS, openPage, runScenario, type Scenario } from '../helpers/live-page'

// A store can be reached through an object that passes every read and write
// on to it, as the `router` that `@geajs/core/router` exports is. What a
// page reads there follows the store, and the store can be observed there.

const state = () => ({ path: '/', params: {} as Record<string, string> })

const far = `
const far = new Proxy({}, {
  get: (_t, prop, receiver) => Reflect.get(store, prop, receiver),
  set: (_t, prop, value) => Reflect.set(store, prop, value),
})`

const scenarios: Scenario[] = [
  {
    // The getters of a page that shows a dialog for the route it is on.
    name: 'a component whose getter reads inside a field, behind a condition',
    state,
    pre: `${far}
class Page extends Component {
  get id() { return far.params.id || '' }
  get open() { return !!this.id }
  template() { return <div class="page">{this.open && <b>issue {this.id}</b>}<i>{far.path}</i></div> }
}`,
    jsx: `<div><Page /></div>`,
    first: `<div><div class="page"><i>/</i></div></div>`,
    steps: [
      [
        (s) => {
          s.store.path = '/issues/5'
          s.store.params = { id: '5' }
        },
        `<div><div class="page"><b>issue 5</b><i>/issues/5</i></div></div>`,
      ],
      [(s) => (s.store.params.id = '6'), `<div><div class="page"><b>issue 6</b><i>/issues/5</i></div></div>`],
      [
        (s) => {
          s.store.path = '/'
          s.store.params = {}
        },
        `<div><div class="page"><i>/</i></div></div>`,
      ],
      [(s) => (s.store.params = { id: '7' }), `<div><div class="page"><b>issue 7</b><i>/</i></div></div>`],
    ],
  },
  {
    name: 'text and an attribute that read a field',
    state,
    pre: far,
    jsx: `<p title={far.path}>{far.path} {far.params.id}</p>`,
    first: `<p title="/">/ </p>`,
    steps: [
      [(s) => (s.store.path = '/a'), `<p title="/a">/a </p>`],
      [(s) => (s.store.params = { id: '1' }), `<p title="/a">/a 1</p>`],
      [(s) => (s.store.params.id = '2'), `<p title="/a">/a 2</p>`],
    ],
  },
]

for (const kind of KINDS) {
  describe(`a store behind an object that passes reads on, with ${kind}`, () => {
    for (const scenario of scenarios) it(scenario.name, () => runScenario(scenario, kind))

    it('is observed through that object', async () => {
      const page = await openPage(kind, { jsx: `<p>{store.path}</p>` }, { store: { state } })
      const store = page.stores.store
      const through = new Proxy({} as typeof store, {
        get: (_t, prop, receiver) => Reflect.get(store, prop, receiver),
        set: (_t, prop, value) => Reflect.set(store, prop, value),
      })
      const heard: string[] = []
      const off = through.observe('path', (path: string) => heard.push(`path ${path}`))
      through.observe('params', (params: object) => heard.push(`params ${JSON.stringify(params)}`))
      through.path = '/a'
      through.params = { id: '1' }
      await page.flush()
      assert.deepEqual(heard, ['path /a', 'params {"id":"1"}'])
      off()
      through.path = '/b'
      await page.flush()
      assert.deepEqual(heard, ['path /a', 'params {"id":"1"}'])
      assert.equal(page.shape(), '<p>/b</p>')
      page.close()
    })
  })
}
