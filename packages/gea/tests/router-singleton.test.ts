import assert from 'node:assert/strict'
import { describe, it, beforeEach, afterEach } from 'node:test'
import { JSDOM } from 'jsdom'
import { createDisposer } from '../src/runtime/disposer'
import { withTracking } from '../src/runtime/with-tracking'
import { Store } from '../src/store'

// `router` of `@geajs/core/router` is not the router itself. It is an object
// that makes the router on first use and passes every read and write on to
// it. A method of the router called on it runs with that object as `this`.
// `observe` then found no store, subscribed nothing and said nothing: a
// binding that read `router.path` or `router.params.id` never ran again.

function installDom(url = 'http://localhost/') {
  const dom = new JSDOM('<!doctype html><html><body></body></html>', { url })
  const names = ['window', 'document', 'HTMLElement', 'Node', 'Event', 'CustomEvent', 'localStorage'] as const
  const scope = globalThis as Record<string, unknown>
  const before: Record<string, unknown> = {}
  for (const name of names) {
    before[name] = scope[name]
    scope[name] = name === 'window' ? dom.window : (dom.window as unknown as Record<string, unknown>)[name]
  }
  return () => {
    Object.assign(scope, before)
    dom.window.close()
  }
}

async function flush() {
  await new Promise((r) => setTimeout(r, 0))
  await new Promise((r) => setTimeout(r, 0))
}

class Home {}
class Issue {}

describe('the router that `@geajs/core/router` exports', () => {
  let restore: () => void
  let router: typeof import('../src/router/singleton').router

  beforeEach(async () => {
    restore = installDom()
    const seed = `singleton-${Date.now()}-${Math.random()}`
    ;({ router } = await import(`../src/router/singleton?${seed}`))
    router.setRoutes({ '/': Home, '/issues/:id': Issue } as never)
    await flush()
  })

  afterEach(() => {
    router.dispose()
    restore()
  })

  it('tells an observer of a field when the page goes elsewhere', async () => {
    const heard: string[] = []
    router.observe('path', (path) => heard.push(`path ${path}`))
    router.observe('params', (params) => heard.push(`params ${JSON.stringify(params)}`))
    router.push('/issues/5')
    await flush()
    assert.deepEqual(heard, ['path /issues/5', 'params {"id":"5"}'])
  })

  it('tells an observer of the whole router', async () => {
    let told = 0
    router.observe('', () => told++)
    router.push('/issues/5')
    await flush()
    assert.equal(told, 1)
  })

  it('stops telling an observer that left', async () => {
    const heard: string[] = []
    const off = router.observe('path', (path) => heard.push(path))
    router.push('/issues/5')
    await flush()
    off()
    router.push('/')
    await flush()
    assert.deepEqual(heard, ['/issues/5'])
  })

  it('runs a binding again that read a field of it', async () => {
    const seen: string[] = []
    const d = createDisposer()
    withTracking(d, {}, () => seen.push(router.path))
    router.push('/issues/5')
    await flush()
    router.push('/')
    await flush()
    assert.deepEqual(seen, ['/', '/issues/5', '/'])
    d.dispose()
  })

  it('runs a binding again that read something inside a field of it', async () => {
    const seen: string[] = []
    const d = createDisposer()
    withTracking(d, {}, () => seen.push(router.params.id ?? 'none'))
    router.push('/issues/5')
    await flush()
    router.push('/issues/6')
    await flush()
    router.push('/')
    await flush()
    assert.deepEqual(seen, ['none', '5', '6', 'none'])
    d.dispose()
  })
})

describe('a store reached through an object that passes reads on to it', () => {
  class Counter extends Store {
    count = 0
    more = { name: 'a' }
  }
  const through = (store: Counter): Counter =>
    new Proxy({} as Counter, {
      get: (_t, prop, receiver) => Reflect.get(store, prop, receiver),
      set: (_t, prop, value) => Reflect.set(store, prop, value),
    })

  it('can be observed there', async () => {
    const far = through(new Counter())
    const heard: string[] = []
    const off = far.observe('count', (count) => heard.push(`count ${count}`))
    far.observe('more.name', (name) => heard.push(`name ${name}`))
    far.count = 1
    far.more.name = 'b'
    await flush()
    assert.deepEqual(heard, ['count 1', 'name b'])
    off()
    far.count = 2
    await flush()
    assert.deepEqual(heard, ['count 1', 'name b'])
  })

  it('is followed by a binding that read it there', async () => {
    const far = through(new Counter())
    const seen: string[] = []
    const d = createDisposer()
    withTracking(d, {}, () => seen.push(`${far.count} ${far.more.name}`))
    far.count = 1
    await flush()
    far.more.name = 'b'
    await flush()
    far.more = { name: 'c' }
    await flush()
    assert.deepEqual(seen, ['0 a', '1 a', '1 b', '1 c'])
    d.dispose()
  })
})
