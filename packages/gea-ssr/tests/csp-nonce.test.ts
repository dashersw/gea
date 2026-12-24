import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { Component, GEA_CREATE_TEMPLATE } from '@geajs/core'
import { handleRequest } from '../src/handle-request.ts'
import { createSSRStream } from '../src/stream.ts'

async function readStream(stream: ReadableStream<Uint8Array>): Promise<string> {
  const reader = stream.getReader()
  const decoder = new TextDecoder()
  let result = ''
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    result += decoder.decode(value)
  }
  return result
}

describe('CSP nonce support', () => {
  it('adds nonce attribute to state script tag', async () => {
    const stream = createSSRStream({
      shellBefore: '<body><div id="app">',
      shellAfter: '</div></body>',
      nonce: 'abc123',
      render: async () => ({ appHtml: '<p>hi</p>', stateJson: '{"S":{"x":1}}' }),
    })
    const html = await readStream(stream)
    assert.ok(html.includes('<script nonce="abc123">window.__GEA_STATE__='))
  })

  it('adds nonce attribute to deferred chunk script tags', async () => {
    const stream = createSSRStream({
      shellBefore: '<body><div id="app">',
      shellAfter: '</div></body>',
      nonce: 'def456',
      render: async () => ({ appHtml: '', stateJson: '{}' }),
      deferreds: [{ id: 'deferred-1', promise: Promise.resolve('<p>loaded</p>') }],
    })
    const html = await readStream(stream)
    assert.ok(html.includes('<script nonce="def456">(function()'))
    assert.doesNotMatch(html, /<script(?! nonce="def456")/)
  })

  it('omits nonce attribute when nonce option is not provided', async () => {
    const stream = createSSRStream({
      shellBefore: '<body><div id="app">',
      shellAfter: '</div></body>',
      render: async () => ({ appHtml: '<p>hi</p>', stateJson: '{"S":{"x":1}}' }),
    })
    const html = await readStream(stream)
    assert.ok(html.includes('<script>window.__GEA_STATE__='))
    assert.ok(!html.includes('nonce'))
  })

  it('escapes special characters in nonce value', async () => {
    const stream = createSSRStream({
      shellBefore: '<body><div id="app">',
      shellAfter: '</div></body>',
      nonce: 'a"b<c>d&e',
      render: async () => ({ appHtml: '', stateJson: '{"S":{"x":1}}' }),
    })
    const html = await readStream(stream)
    assert.ok(html.includes('nonce="a&quot;b&lt;c&gt;d&amp;e"'))
  })
})

describe('CSP nonce through handleRequest', () => {
  const indexHtml = '<!DOCTYPE html><html><head></head><body><div id="app"></div></body></html>'

  class Page extends Component {
    [GEA_CREATE_TEMPLATE](): Node {
      const slot = document.createElement('div')
      slot.id = 'slot'
      slot.textContent = 'Loading'
      return slot
    }
  }

  it('puts the nonce set in onBeforeRender on every inline script', async () => {
    const store = { count: 1 }
    const handler = handleRequest(Page, {
      indexHtml,
      storeRegistry: { Store: store },
      onBeforeRender(context) {
        context.nonce = 'per-request'
        context.deferreds = [{ id: 'slot', promise: Promise.resolve('<p>loaded</p>') }]
      },
    })
    const html = await (await handler(new Request('http://localhost/'))).text()
    // The queue, the state and the chunk: three inline scripts, all carrying the nonce.
    assert.equal(html.match(/<script nonce="per-request">/g)?.length, 3)
    assert.doesNotMatch(html, /<script(?! nonce="per-request")/)
  })

  it('emits no nonce when the request sets none', async () => {
    const handler = handleRequest(Page, {
      indexHtml,
      onBeforeRender(context) {
        context.deferreds = [{ id: 'slot', promise: Promise.resolve('<p>loaded</p>') }]
      },
    })
    const html = await (await handler(new Request('http://localhost/'))).text()
    assert.ok(html.includes('<script>'))
    assert.ok(!html.includes('nonce'))
  })
})
