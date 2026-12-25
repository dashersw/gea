import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { Component, GEA_CREATE_TEMPLATE } from '@geajs/core'
import { reactiveStyleProp } from '@geajs/core/compiler-runtime'
import { renderToString } from '../src/render.ts'

// Static-key style objects compile to one `reactiveStyleProp` call per
// property. SSR renders with linkedom, whose style object hyphenates custom
// property names; these bindings must still reach the HTML as written (#181).

class StyleProps extends Component {
  color = 'blue';
  [GEA_CREATE_TEMPLATE](d: any): Node {
    const root = document.createElement('div')
    root.id = 'styled'
    reactiveStyleProp(root, d, this, '--myColor', () => this.color)
    reactiveStyleProp(root, d, this, 'color', () => 'var(--myColor)')
    reactiveStyleProp(root, d, this, 'padding', () => 8)
    return root
  }
}

const styleOf = (html: string, id: string): string => {
  const m =
    new RegExp(`id="${id}"[^>]*style="([^"]*)"`).exec(html) ?? new RegExp(`style="([^"]*)"[^>]*id="${id}"`).exec(html)
  assert.ok(m, `no style attribute on #${id} in ${html}`)
  return m[1]
}

describe('SSR style prop bindings', () => {
  it('keep custom property case and sibling declarations (#181)', () => {
    const style = styleOf(renderToString(StyleProps), 'styled')
    assert.match(style, /--myColor:\s*blue/)
    assert.doesNotMatch(style, /--my-color/)
    assert.match(style, /color:\s*var\(--myColor\)/)
    assert.match(style, /padding:\s*8px/)
  })
})
