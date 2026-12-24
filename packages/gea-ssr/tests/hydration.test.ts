import { describe, it, beforeEach, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { JSDOM } from 'jsdom'
import { restoreStoreState, hydrate } from '../src/client.ts'
import { createSSRStream } from '../src/stream.ts'

let dom: JSDOM
let previous: Record<string, unknown>

/** `beforeParse` runs with the globals installed, before any script of the page. */
function setupDOM(html: string, runScripts?: 'dangerously', beforeParse?: (window: JSDOM['window']) => void) {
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
  dom = new JSDOM(html, {
    runScripts,
    beforeParse(window) {
      Object.assign(globalThis, {
        window,
        document: window.document,
        HTMLElement: window.HTMLElement,
        Node: window.Node,
        NodeFilter: window.NodeFilter,
        Event: window.Event,
        MutationObserver: window.MutationObserver,
        requestAnimationFrame: (cb: FrameRequestCallback) => setTimeout(() => cb(Date.now()), 0),
        cancelAnimationFrame: (id: number) => clearTimeout(id),
      })
      beforeParse?.(window)
    },
  })
}

/** A deferred module script runs once the document is parsed. JSDOM gets there a task after construction. */
function parsed(): Promise<void> {
  if (document.readyState !== 'loading') return Promise.resolve()
  return new Promise((resolve) => document.addEventListener('DOMContentLoaded', () => resolve(), { once: true }))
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

  it('renders into empty container as fallback', async () => {
    setupDOM('<!doctype html><html><body><div id="app"></div></body></html>')
    await parsed()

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
    assert.equal(root.querySelector('#empty')!.childNodes.length, 0, 'an empty chunk empties its placeholder')

    let clicks = 0
    let slot: Element | null = null
    class InteractiveApp extends App {
      render(el: Element) {
        el.innerHTML = appHtml
        slot = el.querySelector('[id="a:b"]')
        el.querySelector('button')!.onclick = () => clicks++
      }
    }
    hydrate(InteractiveApp, root)
    assert.equal(root.querySelector('input'), input)
    assert.equal(input.value, 'edited before hydration')
    assert.equal(input.parentNode, slot, 'streamed nodes move into the placeholder the client created')
    assert.equal(slot!.textContent, 'firstsecond')
    assert.equal(root.querySelector('#empty')!.childNodes.length, 0)
    assert.equal(root.textContent, 'ClickfirstsecondFailed')
    root.querySelector('button')!.click()
    assert.equal(clicks, 1)

    // Whatever owns the placeholder still owns what was streamed into it.
    slot!.remove()
    assert.equal(root.textContent, 'ClickFailed')
  })

  it('drops an early chunk whose placeholder the client did not render', async () => {
    const stream = createSSRStream({
      shellBefore: '<!doctype html><body><section id="app">',
      shellAfter: '</section></body>',
      render: async () => ({ appHtml: '<p>kept</p><div id="gone">Loading</div>', stateJson: '{}' }),
      deferreds: [{ id: 'gone', promise: Promise.resolve('<em>streamed</em>') }],
    })
    setupDOM(await new Response(stream).text(), 'dangerously')
    const root = document.getElementById('app')!
    assert.equal(root.querySelector('#gone')!.innerHTML, '<em>streamed</em>')
    class WithoutSlot extends App {
      render(el: Element) {
        el.innerHTML = '<p>kept</p>'
      }
    }
    hydrate(WithoutSlot, root)
    assert.equal(root.innerHTML, '<p>kept</p>')
  })

  it('applies chunks arriving after mount directly to the live placeholder', async () => {
    const appHtml = '<div id="late">Loading</div>'
    const stream = createSSRStream({
      shellBefore: '<!doctype html><body><section id="app">',
      shellAfter: '</section></body>',
      render: async () => ({ appHtml, stateJson: '{}' }),
      deferreds: [{ id: 'late', promise: Promise.resolve('<em>Finished</em>') }],
    })
    // Hold back the chunk script until the client has mounted.
    const [shell, late] = (await new Response(stream).text()).split('</body>')
    setupDOM(shell, 'dangerously')
    const root = document.getElementById('app')!
    class LateApp extends App {
      render(el: Element) {
        el.innerHTML = appHtml
      }
    }
    hydrate(LateApp, root)
    const slot = root.querySelector('#late')!
    assert.equal(root.textContent, 'Loading')
    const script = document.createElement('script')
    script.textContent = JSDOM.fragment(late).querySelector('script')!.textContent
    document.body.append(script)
    assert.equal(root.innerHTML, '<div id="late"><em>Finished</em></div>')
    assert.equal(root.querySelector('#late'), slot, 'the placeholder the client created stays in place')
    // The app can still remove the placeholder, and the streamed content goes with it.
    slot.remove()
    assert.equal(root.innerHTML, '')
    await parsed()
    hydrate(LateApp, root)
    assert.equal(root.textContent, 'Loading', 'a new mount must not replay old content')
  })

  it('restores store state before App construction', async () => {
    setupDOM('<!doctype html><html><body><div id="app"><div id="0">content</div></div></body></html>')
    await parsed()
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

  // An `async` entry script can run while the response is still streaming.
  describe('called before the document is parsed', () => {
    const appHtml = '<main><h1>Title</h1><div id="slot">Loading</div></main>'

    it('waits for the markup and the state of a response with deferred chunks', async () => {
      const stream = createSSRStream({
        // The entry runs with the root open and nothing in it yet.
        shellBefore: '<!doctype html><body><section id="app"><script>runEntry()</script>',
        shellAfter: '</section></body>',
        render: async () => ({ appHtml, stateJson: '{"CountStore":{"count":42}}' }),
        deferreds: [{ id: 'slot', promise: Promise.resolve('<em>Streamed</em>') }],
      })
      const html = await new Response(stream).text()

      const countStore = { count: 0 }
      const mounts: number[] = []
      let mountsWhenEntryReturned = -1
      setupDOM(html, 'dangerously', (window) => {
        window.runEntry = () => {
          const root = window.document.getElementById('app')!
          class EarlyApp extends App {
            constructor() {
              super()
              mounts.push(countStore.count)
            }
            render(el: Element) {
              el.innerHTML = appHtml
            }
          }
          hydrate(EarlyApp, root, { storeRegistry: { CountStore: countStore } })
          mountsWhenEntryReturned = mounts.length
        }
      })
      assert.equal(mountsWhenEntryReturned, 0, 'must not mount while the markup is still to come')

      await Promise.resolve()
      // The state script follows the markup, so having the state means having both.
      assert.deepEqual(mounts, [42])
      assert.equal(document.getElementById('slot')!.innerHTML, '<em>Streamed</em>')

      await parsed()
      assert.equal(mounts.length, 1, 'mounts once')
    })

    it('waits for the end of a response without deferred chunks', async () => {
      const stream = createSSRStream({
        shellBefore: '<!doctype html><body><section id="app"><script>runEntry()</script>',
        shellAfter: '</section></body>',
        render: async () => ({ appHtml, stateJson: '{"CountStore":{"count":7}}' }),
      })
      const html = await new Response(stream).text()

      const countStore = { count: 0 }
      const mounts: number[] = []
      setupDOM(html, 'dangerously', (window) => {
        window.runEntry = () => {
          class EarlyApp extends App {
            constructor() {
              super()
              mounts.push(countStore.count)
            }
          }
          hydrate(EarlyApp, window.document.getElementById('app'), { storeRegistry: { CountStore: countStore } })
        }
      })
      assert.deepEqual(mounts, [])
      await parsed()
      assert.deepEqual(mounts, [7])
      assert.equal(document.getElementById('app')!.innerHTML, '<div>app content</div>')
    })
  })
})
