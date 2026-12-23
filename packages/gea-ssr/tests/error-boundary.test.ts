import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { Component, GEA_CREATE_TEMPLATE } from '@geajs/core'
import { mount } from '@geajs/core/compiler-runtime'
import { router, RouterView } from '@geajs/core/router'
import { handleRequest } from '../src/handle-request.ts'
import { renderToString } from '../src/render.ts'

type Disposer = Parameters<typeof mount>[3]

class WorkingComponent extends Component {
  [GEA_CREATE_TEMPLATE](): Node {
    const p = document.createElement('p')
    p.textContent = 'works'
    return p
  }
}

class FailingComponent extends Component {
  [GEA_CREATE_TEMPLATE](): Node {
    throw new Error('render failed')
  }
}

describe('SSR error boundary', () => {
  it('renders normally when no error', () => {
    const html = renderToString(WorkingComponent)
    assert.equal(html, '<p>works</p>')
  })

  it('returns fallback HTML when component throws and onRenderError is set', () => {
    const html = renderToString(
      FailingComponent,
      {},
      {
        onRenderError: (err) => `<div class="ssr-error">Error: ${err.message}</div>`,
      },
    )
    assert.equal(html, '<div class="ssr-error">Error: render failed</div>')
  })

  it('disposes a partially mounted component before rendering the fallback', () => {
    let disposed = 0
    class PartialApp extends FailingComponent {
      dispose() {
        disposed++
        super.dispose()
      }
    }

    const html = renderToString(
      PartialApp,
      {},
      {
        onRenderError() {
          assert.equal(disposed, 1)
          return '<p>fallback</p>'
        },
      },
    )
    assert.equal(html, '<p>fallback</p>')
    assert.equal(disposed, 1)
  })

  it('re-throws when no onRenderError handler', () => {
    assert.throws(() => renderToString(FailingComponent), /render failed/)
  })

  it('reports the render error when dispose() of the failed component also throws', () => {
    class Broken extends FailingComponent {
      dispose() {
        throw new Error('dispose failed')
      }
    }
    assert.throws(() => renderToString(Broken), /render failed/)
    assert.equal(
      renderToString(Broken, {}, { onRenderError: (err) => `<p>${err.message}</p>` }),
      '<p>render failed</p>',
    )
  })

  it('still reports a dispose() failure after a successful render', () => {
    class LeakyTeardown extends WorkingComponent {
      dispose() {
        throw new Error('dispose failed')
      }
    }
    assert.throws(() => renderToString(LeakyTeardown), /dispose failed/)
  })

  // What a page acquires in `created()` (a subscription, a timer, a socket)
  // has to be released even when its own template is what failed.
  describe('releases every component of a failed render', () => {
    let open: string[] = []

    class Tracked extends Component {
      label = 'tracked'
      created() {
        open.push(this.label)
      }
      dispose() {
        open = open.filter((label) => label !== this.label)
        super.dispose()
      }
    }

    class FailingChild extends Tracked {
      label = 'child';
      [GEA_CREATE_TEMPLATE](): Node {
        throw new Error('child failed')
      }
    }

    class Sibling extends Tracked {
      label = 'sibling';
      [GEA_CREATE_TEMPLATE](): Node {
        return document.createElement('aside')
      }
    }

    class Middle extends Tracked {
      label = 'middle';
      [GEA_CREATE_TEMPLATE](disposer: Disposer): Node {
        const el = document.createElement('section')
        mount(Sibling, el, {}, disposer, null, this)
        mount(FailingChild, el, {}, disposer, null, this)
        return el
      }
    }

    class Root extends Tracked {
      label = 'root';
      [GEA_CREATE_TEMPLATE](disposer: Disposer): Node {
        const el = document.createElement('main')
        mount(Middle, el, {}, disposer, null, this)
        return el
      }
    }

    it('a nested child that throws, its ancestors and its mounted siblings', () => {
      open = []
      let openAtFallback: string[] | null = null
      const html = renderToString(
        Root,
        {},
        {
          onRenderError(err) {
            openAtFallback = [...open]
            return `<p>${err.message}</p>`
          },
        },
      )
      assert.equal(html, '<p>child failed</p>')
      assert.deepEqual(openAtFallback, [], 'everything is released before the fallback renders')
      assert.deepEqual(open, [])
    })

    it('a route page that throws under a RouterView', async () => {
      open = []
      class Page extends Tracked {
        label = 'page';
        [GEA_CREATE_TEMPLATE](disposer: Disposer): Node {
          const el = document.createElement('article')
          mount(FailingChild, el, {}, disposer, null, this)
          return el
        }
      }
      const routes = { '/': Page }
      class App extends Tracked {
        label = 'app';
        [GEA_CREATE_TEMPLATE](disposer: Disposer): Node {
          const el = document.createElement('div')
          mount(RouterView, el, { router: () => router, routes: () => routes }, disposer, null, this)
          return el
        }
      }
      let openAtFallback: string[] | null = null
      const handler = handleRequest(App, {
        routes,
        indexHtml: '<!DOCTYPE html><html><head></head><body><div id="app"></div></body></html>',
        onRenderError(err) {
          openAtFallback = [...open]
          return `<p>${err.message}</p>`
        },
      })
      const html = await (await handler(new Request('http://localhost/'))).text()
      assert.ok(html.includes('<p>child failed</p>'))
      assert.deepEqual(openAtFallback, [])
      assert.deepEqual(open, [])
    })
  })
})
