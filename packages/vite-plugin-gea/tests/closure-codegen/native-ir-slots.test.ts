import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { parse } from '@babel/parser'
import { walkJsxToTemplate } from '../../src/closure-codegen/generator.ts'
import { BOOL_ATTRS, NATIVE_BOOL_ATTRS } from '../../src/closure-codegen/generator/generator-attrs.ts'

// A native build writes the slots of a template into its IR, and the native
// renderer draws an attribute by the kind of its slot. So what a native build
// calls a slot changes only together with that renderer: the fixes made for
// the browser (more attributes that are there or not, the number of an
// element for the keyed list in it) stay out of the IR.

function slotsOf(jsx: string, web: boolean) {
  const ast = parse(`const _ = ${jsx}`, { sourceType: 'module', plugins: ['typescript', 'jsx'] })
  return walkJsxToTemplate((ast.program.body[0] as any).declarations[0].init, { web }).slots
}

const kindOf = (name: string, web: boolean) => slotsOf(`<input ${name}={store.on} />`, web)[0].kind

describe('the slots of a native build', () => {
  it('calls an attribute what the released native renderer knows it as', () => {
    const released = [
      'disabled',
      'checked',
      'readonly',
      'readOnly',
      'hidden',
      'required',
      'autofocus',
      'multiple',
      'selected',
      'open',
      'indeterminate',
      'contenteditable',
      'contentEditable',
    ]
    assert.deepEqual([...NATIVE_BOOL_ATTRS], released)
    for (const name of released) assert.equal(kindOf(name, false), 'bool', name)
    for (const name of BOOL_ATTRS) {
      if (!NATIVE_BOOL_ATTRS.has(name)) assert.equal(kindOf(name, false), 'attr', name)
    }
  })

  it('keeps the wider list for a browser build', () => {
    assert.equal(kindOf('autoFocus', true), 'bool')
    assert.equal(kindOf('autoFocus', false), 'attr')
    assert.equal(kindOf('contentEditable', true), 'attr')
    assert.equal(kindOf('contentEditable', false), 'bool')
  })

  it('gives a keyed list alone in its element the payload it had', () => {
    const jsx = `<ul>{store.rows.map((row) => <li key={row.id}>{row.name}</li>)}</ul>`
    const native = slotsOf(jsx, false).find((slot) => slot.kind === 'keyed-list')!
    assert.deepEqual(Object.keys(native.payload.anchorless), ['parentWalk', 'parentWalkKinds'])
    const web = slotsOf(jsx, true).find((slot) => slot.kind === 'keyed-list')!
    assert.equal(web.payload.anchorless.element, 0)
  })
})
