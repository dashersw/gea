import { describe, it, beforeEach, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { JSDOM } from 'jsdom'
import { restoreStoreState, hydrate } from '../src/client.ts'
import { createSSRStream } from '../src/stream.ts'

let dom: JSDOM
let previous: Record<string, unknown>

function setupDOM(html: string, runScripts?: 'dangerously') {
  dom = new JSDOM(html, { runScripts })
  previous = {
    window: globalThis.window,
    document: globalThis.document,
    HTMLElement: globalThis.HTMLElement,
    Node: globalThis.Node,
    NodeFilter: globalThis.NodeFilter,
    Event: globalThis.Event,
    MutationObserver: globalThis.MutationObserver,
    requestAnimationFrame: globalThis.requestAnimationFrame,
    cancelAnimationFrame: globalThis.cancelAnimationFrame,
  }
  Object.assign(globalThis, {
    window: dom.window,
    document: dom.window.document,
    HTMLElement: dom.window.HTMLElement,
    Node: dom.window.Node,
    NodeFilter: dom.window.NodeFilter,
    Event: dom.window.Event,
    MutationObserver:
      dom.window.MutationObserver ||
      class {
        observe() {}
        disconnect() {}
      },
    requestAnimationFrame: (cb: FrameRequestCallback) => setTimeout(() => cb(Date.now()), 0),
    cancelAnimationFrame: (id: number) => clearTimeout(id),
  })
}

function teardownDOM() {
  Object.assign(globalThis, previous)
  dom?.window?.close()
}

describe('restoreStoreState', () => {
  beforeEach(() => {
    setupDOM('<!doctype html><html><body></body></html>')
  })

  afterEach(() => {
    teardownDOM()
  })

  it('restores serialized state from __GEA_STATE__ into store instances', () => {
    window.__GEA_STATE__ = {
      TodoStore: {
        todos: [
          { id: '1', text: 'First', done: false },
          { id: '2', text: 'Second', done: true },
        ],
        filter: 'all',
      },
    }

    const todoStore: { todos: Array<Record<string, unknown>>; filter: string } = { todos: [], filter: '' }
    restoreStoreState({ TodoStore: todoStore })

    assert.equal(todoStore.todos.length, 2)
    assert.equal(todoStore.todos[0].text, 'First')
    assert.equal(todoStore.todos[1].done, true)
    assert.equal(todoStore.filter, 'all')
  })

  it('skips missing stores gracefully', () => {
    window.__GEA_STATE__ = {
      OtherStore: { value: 42 },
    }

    const myStore = { value: 0 }
    restoreStoreState({ MyStore: myStore })

    assert.equal(myStore.value, 0)
  })

  it('handles missing __GEA_STATE__ gracefully', () => {
    delete window.__GEA_STATE__

    const store = { count: 5 }
    restoreStoreState({ Store: store })

    assert.equal(store.count, 5)
  })

  it('restores null from SSR when preserveNull is true', () => {
    window.__GEA_STATE__ = {
      Store1: { user: null },
    }

    const store: Record<string, unknown> = { user: 'default-client-value' }
    restoreStoreState({ Store1: store }, { preserveNull: true })
    assert.equal(store.user, null)
  })

  it('skips null from SSR by default (backward compatible)', () => {
    window.__GEA_STATE__ = {
      Store1: { user: null },
    }

    const store: Record<string, unknown> = { user: 'default-client-value' }
    restoreStoreState({ Store1: store })
    assert.equal(store.user, 'default-client-value')
  })
})

describe('hydrate', () => {
  class App {
    props = {}
    render(el: Element) {
      el.innerHTML = '<div>app content</div>'
    }
  }

  afterEach(() => {
    teardownDOM()
  })

  it('throws when target element is null', () => {
    setupDOM('<!doctype html><html><body></body></html>')

    assert.throws(() => hydrate(App, null), { message: /target element not found/ })
  })

  it('renders into empty container as fallback', () => {
    setupDOM('<!doctype html><html><body><div id="app"></div></body></html>')

    const el = document.getElementById('app')!
    hydrate(App, el)
    assert.equal(el.innerHTML, '<div>app content</div>')
  })

  it('preserves early content and user edits while mounting interactive siblings', async () => {
    const appHtml =
      '<main><button>Click</button><div id="a:b">Early</div><div id="empty">Empty</div><div id="fail">Failed</div></main>'
    const stream = createSSRStream({
      shellBefore: '<!doctype html><body><section id="custom">',
      shellAfter: '</section></body>',
      render: async () => ({ appHtml, stateJson: '{}' }),
      deferreds: [
        { id: 'a:b', promise: Promise.resolve('first<input value="initial"><b>second</b>') },
        { id: 'empty', promise: Promise.resolve('') },
        { id: 'fail', promise: Promise.reject(new Error('failed')) },
      ],
    })
    setupDOM(await new Response(stream).text(), 'dangerously')
    const root = document.getElementById('custom')!
    const input = root.querySelector('input')!
    assert.ok(input)
    input.value = 'edited before hydration'
    assert.equal(root.querySelector('#empty'), null)

    let clicks = 0
    class InteractiveApp extends App {
      render(el: Element) {
        el.innerHTML = appHtml
        el.querySelector('button')!.onclick = () => clicks++
      }
    }
    hydrate(InteractiveApp, root)
    assert.equal(root.querySelector('input'), input)
    assert.equal(input.value, 'edited before hydration')
    assert.equal(root.querySelector('#empty'), null)
    assert.equal(root.textContent, 'ClickfirstsecondFailed')
    root.querySelector('button')!.click()
    assert.equal(clicks, 1)
  })

  it('applies chunks arriving after mount directly to the live placeholder', async () => {
    const appHtml = '<div id="late">Loading</div>'
    const stream = createSSRStream({
      shellBefore: '<!doctype html><body><section id="app">',
      shellAfter: '</section></body>',
      render: async () => ({ appHtml, stateJson: '{}' }),
      deferreds: [{ id: 'late', promise: Promise.resolve('<em>Finished</em>') }],
    })
    // Hold back the replacement script until the client has mounted.
    const [shell, late] = (await new Response(stream).text()).split('</body>')
    setupDOM(shell, 'dangerously')
    const root = document.getElementById('app')!
    class LateApp extends App {
      render(el: Element) {
        el.innerHTML = appHtml
      }
    }
    hydrate(LateApp, root)
    assert.equal(root.textContent, 'Loading')
    const script = document.createElement('script')
    script.textContent = JSDOM.fragment(late).querySelector('script')!.textContent
    document.body.append(script)
    assert.equal(root.innerHTML, '<em>Finished</em>')
    hydrate(LateApp, root)
    assert.equal(root.textContent, 'Loading', 'a new mount must not replay old content')
  })

  it('restores store state before App construction', () => {
    setupDOM('<!doctype html><html><body><div id="app"><div id="0">content</div></div></body></html>')
    window.__GEA_STATE__ = {
      CountStore: { count: 42 },
    }

    const countStore = { count: 0 }
    let countAtConstruction = -1

    class CounterApp extends App {
      constructor() {
        super()
        countAtConstruction = countStore.count
      }
    }

    hydrate(CounterApp, document.getElementById('app'), {
      storeRegistry: { CountStore: countStore },
    })

    assert.equal(countAtConstruction, 42, 'Store state must be restored before App constructor runs')
  })
})
