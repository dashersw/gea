import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { Component } from '@geajs/core'
import { renderToString } from '../src/render.ts'
import { GEA_CREATE_TEMPLATE } from '@geajs/core'
import { reactiveValue } from '@geajs/core/compiler-runtime'

// The v2 SSR path uses real @geajs/core Component instances: the compiler emits
// a `[GEA_CREATE_TEMPLATE](disposer)` method on each subclass that returns a
// DOM Node. Tests here short-circuit the compiler by defining that method
// directly.

class SimpleComponent extends Component {
  [GEA_CREATE_TEMPLATE](): Node {
    const d = document.createElement('div')
    d.textContent = 'Hello World'
    return d
  }
}

class PropsComponent extends Component<{ name: string }> {
  [GEA_CREATE_TEMPLATE](): Node {
    const d = document.createElement('div')
    d.textContent = String(this.props.name)
    return d
  }
}

class ComponentWithCreated extends Component {
  state = ''
  created() {
    this.state = 'initialized'
  }
  [GEA_CREATE_TEMPLATE](): Node {
    const d = document.createElement('div')
    d.textContent = this.state
    return d
  }
}

class EmptyTemplate extends Component {
  [GEA_CREATE_TEMPLATE](): Node {
    return document.createDocumentFragment()
  }
}

describe('renderToString', () => {
  it('renders a simple component to HTML string', () => {
    const html = renderToString(SimpleComponent as any)
    assert.equal(html, '<div>Hello World</div>')
  })

  it('passes props to component', () => {
    const html = renderToString(PropsComponent as any, { name: 'Gea' })
    assert.equal(html, '<div>Gea</div>')
  })

  it('created() runs via constructor before template()', () => {
    const html = renderToString(ComponentWithCreated as any)
    assert.equal(html, '<div>initialized</div>')
  })

  it('returns empty string for empty template', () => {
    const html = renderToString(EmptyTemplate as any)
    assert.equal(html, '')
  })

  // The compiler binds `value={...}` by assigning the element's `value`.
  describe('bound form values', () => {
    type Disposer = Parameters<typeof reactiveValue>[1]

    function form(html: string, value: unknown) {
      return class extends Component {
        [GEA_CREATE_TEMPLATE](disposer: Disposer): Node {
          const template = document.createElement('template')
          template.innerHTML = html
          const control = template.content.firstChild as HTMLInputElement
          reactiveValue(control, disposer, this, () => value)
          return control
        }
      }
    }

    it('selects the option a select is bound to', () => {
      const options = '<option value="a">A</option><option value="b">B</option><option>C</option>'
      assert.equal(
        renderToString(form(`<select>${options}</select>`, 'b')),
        '<select><option value="a">A</option><option selected value="b">B</option><option>C</option></select>',
      )
      // An option without a `value` attribute is matched by its text.
      assert.equal(
        renderToString(form(`<select>${options}</select>`, 'C')),
        '<select><option value="a">A</option><option value="b">B</option><option selected>C</option></select>',
      )
    })

    it('moves the selection off an option marked selected in the template', () => {
      const html = '<select><option value="a" selected>A</option><option value="b">B</option></select>'
      assert.equal(
        renderToString(form(html, 'b')),
        '<select><option value="a">A</option><option selected value="b">B</option></select>',
      )
    })

    it('selects nothing when no option has the bound value', () => {
      const html = '<select><option value="a" selected>A</option><option value="b">B</option></select>'
      assert.equal(
        renderToString(form(html, 'missing')),
        '<select><option value="a">A</option><option value="b">B</option></select>',
      )
    })

    it('writes input and textarea values into the markup', () => {
      assert.equal(renderToString(form('<input>', 'Ada')), '<input value="Ada">')
      assert.equal(renderToString(form('<textarea></textarea>', 'Notes')), '<textarea>Notes</textarea>')
    })
  })
})
