/**
 * Unit tests for runtime/mount.ts.
 *
 * Covers class-based, function-returning-Element, function-returning-Component,
 * and lazy (Promise-resolved) variants. Asserts the mounted element is attached
 * to the parent and that disposer cleanup detaches / disposes it.
 */

import assert from 'node:assert/strict'
import { describe, it, beforeEach, afterEach } from 'node:test'
import { installDom } from '../../../../tests/helpers/jsdom-setup'
import { mount } from '../../src/runtime/mount'
import { Component } from '../../src/runtime/component'
import { createDisposer } from '../../src/runtime/disposer'
import { GEA_CREATE_TEMPLATE, GEA_ELEMENT } from '../../src/runtime/symbols'

let teardown: () => void

class Greeter extends Component {
  [GEA_CREATE_TEMPLATE](_d: any): Node {
    const el = document.createElement('span')
    el.textContent = 'hi ' + (this.props.who ?? '?')
    ;(this as any)[GEA_ELEMENT] = el
    return el
  }
}

describe('mount', () => {
  beforeEach(() => {
    teardown = installDom()
  })
  afterEach(() => {
    teardown()
  })

  it('mounts a class Component and attaches its element to parent', () => {
    const parent = document.createElement('div')
    document.body.appendChild(parent)
    const disposer = createDisposer()
    const inst = mount(Greeter, parent, { who: () => 'world' }, disposer) as Component
    assert.ok(inst instanceof Component)
    assert.equal(parent.querySelector('span')?.textContent, 'hi world')
  })

  it('disposer cleanup removes the class-mounted element', () => {
    const parent = document.createElement('div')
    document.body.appendChild(parent)
    const disposer = createDisposer()
    mount(Greeter, parent, { who: () => 'x' }, disposer)
    assert.equal(parent.children.length, 1)
    disposer.dispose()
    assert.equal(parent.children.length, 0)
  })

  it('mounts a function returning an Element directly', () => {
    const parent = document.createElement('div')
    document.body.appendChild(parent)
    const disposer = createDisposer()
    const fn = (props: any) => {
      const el = document.createElement('p')
      el.textContent = 'fn-' + props.label
      return el
    }
    const result = mount(fn, parent, { label: () => 'ok' }, disposer)
    assert.equal(result, null)
    assert.equal(parent.querySelector('p')?.textContent, 'fn-ok')
    disposer.dispose()
    assert.equal(parent.children.length, 0)
  })

  it('mounts a lazy Promise that resolves to a class component', async () => {
    const parent = document.createElement('div')
    document.body.appendChild(parent)
    const disposer = createDisposer()
    const lazy = Promise.resolve(Greeter)
    const inst = (await mount(lazy, parent, { who: () => 'lazy' }, disposer)) as Component
    assert.ok(inst instanceof Component)
    assert.equal(parent.querySelector('span')?.textContent, 'hi lazy')
  })

  it('mounts a lazy Promise that resolves to an esm-module-like { default }', async () => {
    const parent = document.createElement('div')
    document.body.appendChild(parent)
    const disposer = createDisposer()
    const lazy = Promise.resolve({ default: Greeter })
    const inst = (await mount(lazy, parent, { who: () => 'mod' }, disposer)) as Component
    assert.ok(inst instanceof Component)
    assert.equal(parent.querySelector('span')?.textContent, 'hi mod')
  })

  // The scope owns the child from construction, so a child that fails halfway
  // through mounting still releases what `created()` acquired.
  it('disposes a class child that throws while mounting', () => {
    let open = 0
    class Broken extends Component {
      created() {
        open++
      }
      [GEA_CREATE_TEMPLATE](_d: any): Node {
        throw new Error('template failed')
      }
      dispose() {
        open--
        super.dispose()
      }
    }
    const parent = document.createElement('div')
    const disposer = createDisposer()
    assert.throws(() => mount(Broken, parent, {}, disposer), /template failed/)
    assert.equal(open, 1)
    disposer.dispose()
    assert.equal(open, 0)
    assert.equal(parent.childNodes.length, 0)
  })

  it('disposes a class child whose created() throws', () => {
    let disposed = 0
    class Broken extends Component {
      created() {
        throw new Error('created failed')
      }
      dispose() {
        disposed++
        super.dispose()
      }
    }
    const disposer = createDisposer()
    assert.throws(() => mount(Broken, document.createElement('div'), {}, disposer), /created failed/)
    disposer.dispose()
    assert.equal(disposed, 1)
  })

  it('disposes a function-returned component that throws while mounting', () => {
    let disposed = 0
    class Broken extends Component {
      [GEA_CREATE_TEMPLATE](_d: any): Node {
        throw new Error('template failed')
      }
      dispose() {
        disposed++
        super.dispose()
      }
    }
    const disposer = createDisposer()
    assert.throws(() => mount(() => new Broken(), document.createElement('div'), {}, disposer), /template failed/)
    disposer.dispose()
    assert.equal(disposed, 1)
  })

  it('disposes a mounted child exactly once', () => {
    let disposed = 0
    class Counted extends Greeter {
      dispose() {
        disposed++
        super.dispose()
      }
    }
    const parent = document.createElement('div')
    const disposer = createDisposer()
    mount(Counted, parent, { who: () => 'x' }, disposer)
    disposer.dispose()
    assert.equal(disposed, 1)
    assert.equal(parent.children.length, 0)
  })
})
