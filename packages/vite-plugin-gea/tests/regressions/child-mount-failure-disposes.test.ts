import assert from 'node:assert/strict'
import { describe, it, beforeEach, afterEach } from 'node:test'
import { installDom } from '../../../../tests/helpers/jsdom-setup'
import { compileJsxComponent, loadRuntimeModules } from '../helpers/compile'

// A child that fails while mounting is still owned by the component that was
// mounting it, so whatever its `created()` acquired is released on dispose.

const CHILD = `
import { Component } from '@geajs/core'

export default class Child extends Component {
  created() {
    globalThis.__open.push('child')
  }
  dispose() {
    globalThis.__open = globalThis.__open.filter((name) => name !== 'child')
    super.dispose()
  }
  template() {
    if (globalThis.__fail) throw new Error('child failed')
    return <p>child</p>
  }
}
`

const PARENT = `
import { Component } from '@geajs/core'
import Child from './Child'

export default class Parent extends Component {
  template() {
    return (
      <section>
        <h1>parent</h1>
        <Child />
      </section>
    )
  }
}
`

type Flags = typeof globalThis & { __open: string[]; __fail: boolean }

describe('a child component that throws while mounting', { concurrency: false }, () => {
  let restoreDom: () => void
  beforeEach(() => {
    restoreDom = installDom()
    ;(globalThis as Flags).__open = []
  })
  afterEach(() => restoreDom())

  async function compile() {
    const [{ default: Component }] = await loadRuntimeModules(`child-mount-failure-${Date.now()}`)
    const Child = await compileJsxComponent(CHILD, '/virtual/Child.tsx', 'Child', { Component })
    return compileJsxComponent(PARENT, '/virtual/Parent.tsx', 'Parent', { Component, Child })
  }

  it('is disposed with its parent', async () => {
    const flags = globalThis as Flags
    flags.__fail = true
    const Parent = await compile()
    const root = document.createElement('div')
    const parent = new Parent()
    assert.throws(() => parent.render(root), /child failed/)
    assert.deepEqual(flags.__open, ['child'])
    parent.dispose()
    assert.deepEqual(flags.__open, [])
  })

  it('mounts and disposes normally when nothing fails', async () => {
    const flags = globalThis as Flags
    flags.__fail = false
    const Parent = await compile()
    const root = document.createElement('div')
    const parent = new Parent()
    parent.render(root)
    assert.equal(root.innerHTML, '<section><h1>parent</h1><p>child</p></section>')
    assert.deepEqual(flags.__open, ['child'])
    parent.dispose()
    assert.deepEqual(flags.__open, [])
    assert.equal(root.innerHTML, '')
  })
})
