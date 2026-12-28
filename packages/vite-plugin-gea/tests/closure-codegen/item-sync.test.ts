import assert from 'node:assert/strict'
import test from 'node:test'
import { flushMicrotasks, installDom } from '../../../../tests/helpers/jsdom-setup'
import { compileForBrowser } from '../../src/browser'
import { compileJsxComponent, loadRuntimeModules, transformGeaSourceToEvalBody } from '../helpers/compile'

for (const [kind, source] of [
  ['direct', 'this.rows'],
  ['nested', 'this.model.rows'],
  ['getter', '(this.rows || [])'],
]) {
  test(`an inherited onItemSync sees the updated DOM once per ${kind} list update`, async (t) => {
    t.after(installDom())
    const [{ default: Component }] = await loadRuntimeModules('item-sync')
    const calls: [string, string][] = []
    const containers = new Map<string, Element>()
    const List = await compileJsxComponent(
      `import { Component } from '@geajs/core'
       class Base extends Component {
         onItemSync(id) { record(id, this.el.textContent) }
         registerListState(id, state) { containers.set(id, state.container) }
         unregisterListState(id) { containers.delete(id) }
       }
       export default class List extends Base {
         rows = []
         model = {rows: []}
         replace(rows) { ${kind === 'nested' ? 'this.model.rows' : 'this.rows'} = rows }
         template() {
           return <ul>{${source}.map(row => <li key={row.id}>{row.id}</li>)}</ul>
         }
       }`,
      '/List.tsx',
      'List',
      { Component, containers, record: (id: string, text: string) => calls.push([id, text]) },
    )
    const list = new List()
    const root = document.createElement('main')
    list.render(root)
    await flushMicrotasks()
    assert.equal(calls.length, 0, 'mounting is handled by onAfterRender')

    list.replace([{ id: 'a' }, { id: 'b' }])
    await flushMicrotasks()
    assert.equal(root.textContent, 'ab')
    assert.equal(calls.length, 1)
    const id = calls[0][0]
    assert.ok(id)
    if (kind === 'getter') assert.equal(containers.get(id), root.firstElementChild)
    else assert.equal(containers.size, 0)
    list.replace([])
    await flushMicrotasks()
    assert.deepEqual(calls, [
      [id, 'ab'],
      [id, ''],
    ])
    if (kind === 'getter') list.replace([{ id: 'late' }])
    list.dispose()
    await flushMicrotasks()
    assert.equal(calls.length, 2, 'queued work must not notify a disposed owner')
    assert.equal(containers.size, 0)
  })
}

test('onItemSync runs after retained rows have their new rendered indices', async (t) => {
  t.after(installDom())
  const [{ default: Component }] = await loadRuntimeModules('item-sync-index')
  const calls: string[] = []
  const List = await compileJsxComponent(
    `import { Component } from '@geajs/core'
     export default class List extends Component {
       rows = [{id:'a'}, {id:'b'}]
       onItemSync() { record(this.el.textContent) }
       dropFirst() { this.rows.splice(0, 1) }
       template() {
         return <ul>{this.rows.map((row, i) => <li key={row.id}>{i}{row.id}</li>)}</ul>
       }
     }`,
    '/List.tsx',
    'List',
    { Component, record: (text: string) => calls.push(text) },
  )
  const list = new List()
  const root = document.createElement('main')
  list.render(root)
  await flushMicrotasks()
  assert.equal(root.textContent, '0a1b')
  list.dropFirst()
  await flushMicrotasks()
  assert.equal(root.textContent, '0b')
  assert.deepEqual(calls, ['0b'])
  list.dispose()
})

test('ordinary lists emit no item synchronization code', async () => {
  const code = await transformGeaSourceToEvalBody(
    `import { Component } from '@geajs/core'
     export default class Plain extends Component {
       rows = []
       template() {
         return <main>
           <ul>{this.rows.map(row => <li key={row.id}>{row.id}</li>)}</ul>
           <ul>{(this.rows || []).map(row => <li key={row.id}>{row.id}</li>)}</ul>
         </main>
       }
     }`,
    '/Plain.tsx',
  )
  assert.doesNotMatch(code, /onItemSync|withListSync|registerListState/)
})

test('only the class inheriting the hook opts in, even with aliased imports and multiple lists', () => {
  const { compiledModules, errors } = compileForBrowser({
    'base.ts': `import { Component } from '@geajs/core'
      class Hooked extends Component { onItemSync() {} }
      export { Hooked as Owner }
      export class Plain extends Component { static onItemSync() {} }`,
    'App.tsx': `import { Owner as Base, Plain } from './base'
      class Intermediate extends Base {}
      export class App extends Intermediate {
        template() {
          return <main>
            <ul>{this.rows.map(row => <li key={row.id}>{row.id}</li>)}</ul>
            <ul>{(this.more || []).map(row => <li key={row.id}>{row.id}</li>)}</ul>
          </main>
        }
      }
      export class Other extends Plain {
        template() { return <ul>{(this.rows || []).map(row => <li key={row.id}>{row.id}</li>)}</ul> }
      }`,
  })
  assert.deepEqual(errors, [])
  const [app, other] = compiledModules['App.tsx'].split('class Other')
  // Each list of the class has the hook, under its own number.
  assert.match(app, /withListSync\(this, 0\)/)
  assert.match(app, /withListSync\(this, 1,/)
  assert.ok(other)
  assert.doesNotMatch(other, /onItemSync|withListSync|listSync/)
})
