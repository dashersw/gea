/**
 * Coercion edge cases for reactiveText getter mode (|| / null clearing, booleans).
 */
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { Store } from '../../src/store'
import { createDisposer } from '../../src/runtime/disposer'
import { reactiveText } from '../../src/runtime/reactive-text'

const flush = (): Promise<void> => new Promise((r) => setTimeout(r, 0))

describe('reactiveText – nullish / || semantics', () => {
  it('getter () => v || "" clears when v becomes null', async () => {
    const s = new Store({ v: 'X' as string | null }) as { v: string | null }
    const node = document.createTextNode('')
    const d = createDisposer()
    reactiveText(node, d, s, () => s.v || '')
    assert.equal(node.nodeValue, 'X')
    s.v = null
    await flush()
    assert.equal(node.nodeValue, '', 'null must not leave prior text in place')
  })

  it('getter () => v && "text" is empty for booleans and keeps 0', async () => {
    const s = new Store({ v: false as unknown }) as { v: unknown }
    const node = document.createTextNode('0')
    const d = createDisposer()
    reactiveText(node, d, s, () => s.v)
    assert.equal(node.nodeValue, '')
    s.v = 0
    await flush()
    assert.equal(node.nodeValue, '0')
    s.v = true
    await flush()
    assert.equal(node.nodeValue, '')
  })

  it('skips booleans in an array value', () => {
    const s = new Store({ v: false }) as { v: boolean }
    const host = document.createElement('div')
    const marker = host.appendChild(document.createComment(''))
    reactiveText(marker, createDisposer(), s, () => [s.v && 'x', true, 0, 'a'])
    assert.equal(host.textContent, '0a')
  })

  it('renders [[false]] as empty text', () => {
    const host = document.createElement('div')
    const marker = host.appendChild(document.createComment(''))
    reactiveText(marker, createDisposer(), new Store(), () => [[false]])
    assert.equal(host.textContent, '')
  })

  it('skips booleans and nullish values in nested arrays', async () => {
    const s = new Store({ v: false }) as { v: boolean }
    const host = document.createElement('div')
    const marker = host.appendChild(document.createComment(''))
    reactiveText(marker, createDisposer(), s, () => [[s.v && 'x', true, null, 0, [false, 'a']], 'b'])
    assert.equal(host.textContent, '0ab')
    s.v = true
    await flush()
    assert.equal(host.textContent, 'x0ab')
  })
})
