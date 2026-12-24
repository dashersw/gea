/**
 * https://github.com/dashersw/gea/issues/190
 *
 * `false` and `true` in a text position must render nothing, like `null` and
 * `undefined`. `0` and attribute values keep their text.
 */
import assert from 'node:assert/strict'
import test from 'node:test'
import { installDom, flushMicrotasks } from '../../../../tests/helpers/jsdom-setup'
import { compileJsxComponent, loadRuntimeModules } from '../helpers/compile'

async function render(name: string, source: string) {
  const [{ default: Component }] = await loadRuntimeModules(`issue190-${name}-${Date.now()}`)
  const App = await compileJsxComponent(source, `/virtual/${name}.tsx`, 'App', { Component })
  const root = document.createElement('div')
  document.body.appendChild(root)
  const view = new App()
  view.render(root)
  await flushMicrotasks()
  return { view, text: (id: string) => root.querySelector('#' + id)!.textContent, root }
}

test('issue #190: booleans in component text and children render nothing', async () => {
  const restoreDom = installDom()

  try {
    const { view, text, root } = await render(
      'Issue190Text',
      `
        import { Component } from '@geajs/core'

        class Card extends Component {
          template({ children }) {
            return <div id="card">{children}</div>
          }
        }

        export default class App extends Component {
          flag = false
          count = 0

          template() {
            return (
              <main aria-hidden={this.flag}>
                <i id="and">{this.flag && 'x'}</i>
                <i id="bare">{this.flag}</i>
                <i id="mixed">a {this.flag} b</i>
                <i id="array">list {[this.flag && 'x', 'a']}</i>
                <i id="branch">{this.count ? <b>x</b> : this.flag}</i>
                <i id="zero">{this.count}</i>
                <Card>{this.flag && 'x'}</Card>
              </main>
            )
          }
        }
      `,
    )

    assert.equal(text('and'), '')
    assert.equal(text('bare'), '')
    assert.equal(text('mixed'), 'a  b')
    assert.equal(text('array'), 'list a')
    assert.equal(text('branch'), '')
    assert.equal(text('zero'), '0')
    assert.equal(text('card'), '')
    assert.equal(root.querySelector('main')!.getAttribute('aria-hidden'), 'false')

    view.flag = true
    await flushMicrotasks()
    assert.equal(text('and'), 'x')
    assert.equal(text('bare'), '')
    assert.equal(text('mixed'), 'a  b')
    assert.equal(text('array'), 'list xa')
    assert.equal(text('card'), 'x')
    assert.equal(root.querySelector('main')!.getAttribute('aria-hidden'), 'true')

    view.flag = false
    await flushMicrotasks()
    assert.equal(text('and'), '')
    assert.equal(text('array'), 'list a')
    assert.equal(text('card'), '')

    view.dispose()
  } finally {
    restoreDom()
  }
})

test('issue #190: booleans in keyed rows render nothing on create and update', async () => {
  const restoreDom = installDom()

  try {
    const { view, text } = await render(
      'Issue190Rows',
      `
        import { Component } from '@geajs/core'

        export default class App extends Component {
          rows = [
            { id: 1, done: false, count: 0 },
            { id: 2, done: true, count: 1 },
          ]

          template() {
            return (
              <div>
                <ul id="and">{this.rows.map((r) => <li key={r.id}>{r.done && 'done'}</li>)}</ul>
                <ul id="bare">{this.rows.map((r) => <li key={r.id}>{r.done}</li>)}</ul>
                <ul id="count">{this.rows.map((r) => <li key={r.id}>{r.count}</li>)}</ul>
              </div>
            )
          }
        }
      `,
    )

    assert.equal(text('and'), 'done')
    assert.equal(text('bare'), '')
    assert.equal(text('count'), '01')

    view.rows[0].done = true
    view.rows[1].done = false
    view.rows[1].count = 0
    await flushMicrotasks()
    assert.equal(text('and'), 'done')
    assert.equal(text('bare'), '')
    assert.equal(text('count'), '00')

    view.dispose()
  } finally {
    restoreDom()
  }
})

test('issue #190: boolean props of a static function component render nothing', async () => {
  const restoreDom = installDom()

  try {
    const { view, text } = await render(
      'Issue190Fn',
      `
        import { Component } from '@geajs/core'

        function Row({ id, value }) {
          return <p id={id}>{value}</p>
        }

        export default class App extends Component {
          template() {
            return (
              <div>
                <Row id="false" value={false} />
                <Row id="true" value={true} />
                <Row id="zero" value={0} />
                <Row id="text" value="x" />
              </div>
            )
          }
        }
      `,
    )

    assert.equal(text('false'), '')
    assert.equal(text('true'), '')
    assert.equal(text('zero'), '0')
    assert.equal(text('text'), 'x')

    view.dispose()
  } finally {
    restoreDom()
  }
})

const branchNameCases: Array<[name: string, declarations: string, jsx: string]> = [
  ['a module constant', `const __v = 'ok'`, `<i id="out">{this.show ? <b>x</b> : __v}</i>`],
  ['a member', `const __v = { label: 'ok' }`, `<i id="out">{this.show ? <b>x</b> : __v.label}</i>`],
  [
    'both __v and __v1',
    `const __v = { ok: 'ok' }\nconst __v1 = 'ok'`,
    `<i id="out">{this.show ? <b>x</b> : __v[__v1]}</i>`,
  ],
]

for (const [index, [name, declarations, jsx]] of branchNameCases.entries()) {
  test(`issue #190: a bare branch value can use ${name} named like the generated temporary`, async () => {
    const restoreDom = installDom()

    try {
      const { view, text } = await render(
        'Issue190BranchName' + index,
        `
          import { Component } from '@geajs/core'
          ${declarations}
          export default class App extends Component {
            show = false
            template() {
              return <div>${jsx}</div>
            }
          }
        `,
      )

      assert.equal(text('out'), 'ok')

      view.dispose()
    } finally {
      restoreDom()
    }
  })
}

test('issue #190: a symbol in a bare branch renders its description', async () => {
  const restoreDom = installDom()

  try {
    const { view, text } = await render(
      'Issue190BranchSymbol',
      `
        import { Component } from '@geajs/core'

        export default class App extends Component {
          show = false
          value = Symbol('label')

          template() {
            return <div><i id="symbol">{this.show ? <b>x</b> : this.value}</i></div>
          }
        }
      `,
    )

    assert.equal(text('symbol'), 'Symbol(label)')

    view.dispose()
  } finally {
    restoreDom()
  }
})
