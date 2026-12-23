import assert from 'node:assert/strict'
import test from 'node:test'
import { flushMicrotasks } from '../../../../tests/helpers/jsdom-setup'
import { createDisposer } from '../../../gea/src/runtime/disposer'
import { subscribe } from '../../../gea/src/runtime/subscribe'
import { withTracking } from '../../../gea/src/runtime/with-tracking'
import { transformCompiledStoreModule } from '../../src/closure-codegen/transform/transform-store.ts'
import { buildEvalPrelude, mergeEvalBindings, transformGeaSourceToEvalBody } from '../helpers/compile'

const source = `import { Store } from '@geajs/core'
interface Task { id: string; done: boolean; cost: number }
export class Project extends Store {
  tasks: Task[] = []
  filter = false
  draft = ''
  get visible(): Task[] {
    const { tasks, filter } = this
    if (filter) return tasks.filter(t => t.done)
    return tasks
  }
  get cost() { return this.tasks.reduce((n, item) => n + item.cost, 0) }
  get total() { return this.cost * 2 }
  get remaining() { return this.tasks.filter(t => !t.done).length }
  get grouped(): Record<string,number> {
    const out:Record<string,number> = {}
    for (const t of this.tasks) out[t.id] = (out[t.id] ?? 0) + t.cost
    return out
  }
}
export default new Project()`

async function fixture(program: string) {
  const code = await transformGeaSourceToEvalBody(program, '/project.ts')
  const bindings = mergeEvalBindings({})
  return new Function(
    ...Object.keys(bindings),
    buildEvalPrelude() + code.replace('export default new Project()', 'return Project'),
  )(...Object.values(bindings))
}

for (const mode of ['lean', 'compiled']) {
  const program =
    mode === 'lean' ? source : source.replace('get visible', 'remove(i: number) { this.tasks.splice(i,1) } get visible')
  test(mode + ' store invalidates a tracked read once per shared source, including transitive getters', async () => {
    const Project = await fixture(program)
    const project = new Project()
    project.tasks = [{ id: 'a', done: false, cost: 3 }]
    const values: string[] = []
    const d = createDisposer()
    withTracking(d, project, () =>
      values.push([project.tasks.length, project.cost, project.total, project.remaining, project.grouped.a].join('/')),
    )
    project.draft = 'a'
    await flushMicrotasks()
    assert.deepEqual(values, ['1/3/6/1/3'])
    project.tasks[0].done = true
    project.tasks[0].cost = 4
    await flushMicrotasks()
    assert.deepEqual(values, ['1/3/6/1/3', '1/4/8/0/4'])
    project.tasks.push({ id: 'b', done: false, cost: 8 })
    await flushMicrotasks()
    assert.equal(values[2], '2/12/24/1/4')
    d.dispose()
    project.tasks[0].cost = 5
    await flushMicrotasks()
    assert.equal(values.length, 3)
  })

  test(
    mode + ' store filters compiled values while public getter and root observers see the complete batch',
    async () => {
      const Project = await fixture(program)
      const project = new Project()
      project.tasks = [{ id: 'a', done: false, cost: 3 }]
      const lists: string[] = [],
        totals: number[] = [],
        publicChanges: string[][] = [],
        root: string[][] = []
      const props = (changes: { prop: string }[]) => changes.map((c) => c.prop)
      subscribe<{ id: string }[]>(project, ['visible'], (items) => lists.push(items.map((i) => i.id).join('/')))
      subscribe<number>(project, ['total'], (v) => totals.push(v))
      project.observe('total', (_v: number, changes: { prop: string }[]) => publicChanges.push(props(changes)))
      project.observe('', (_v: unknown, changes: { prop: string }[]) => root.push(props(changes)))
      project.draft = 'x'
      await flushMicrotasks()
      assert.deepEqual(lists, [])
      assert.deepEqual(publicChanges, [['draft']])
      project.filter = true
      await flushMicrotasks()
      assert.deepEqual(lists, [''])
      project.tasks[0].done = true
      project.filter = false
      project.draft = 'y'
      await flushMicrotasks()
      assert.deepEqual(lists, ['', 'a'])
      assert.equal(totals.at(-1), 6)
      assert.deepEqual(root, [['draft'], ['filter'], ['tasks', 'filter', 'draft']])
      assert.deepEqual(publicChanges, root)
    },
  )

  test(mode + ' store re-evaluates other getters after a write through a derived array', async () => {
    const Project = await fixture(program)
    const project = new Project()
    project.tasks = [{ id: 'a', done: false, cost: 1 }]
    const values: number[] = []
    subscribe<number>(project, ['total'], (v) => values.push(v))
    project.visible[0].cost = 7
    await flushMicrotasks()
    assert.deepEqual(values, [14])
    project.draft = 'other'
    await flushMicrotasks()
    assert.deepEqual(values, [14])
  })

  test(mode + ' store reentrant writes use a new batch, including writes from the same listener', async () => {
    const Project = await fixture(program)
    const project = new Project()
    const d = createDisposer()
    const values: number[] = []
    withTracking(d, project, () => {
      values.push(project.cost + project.total)
      if (project.cost === 3) project.tasks[0].cost = 4
    })
    project.tasks = [{ id: 'a', done: false, cost: 3 }]
    await flushMicrotasks()
    assert.deepEqual(values, [0, 9, 12])
    d.dispose()
  })

  test(mode + ' store restores filtering when mixed public and internal observers separate', async () => {
    const Project = await fixture(program)
    const project = new Project()
    let count = 0
    const off = subscribe<number>(project, ['total'], () => count++)
    const a = project.observe('total', () => {})
    const b = project.observe('total', () => {})
    a()
    a()
    project.draft = 'still public'
    await flushMicrotasks()
    assert.equal(count, 1)
    b()
    project.draft = 'unrelated'
    await flushMicrotasks()
    assert.equal(count, 1)
    project.tasks = [{ id: 'a', done: false, cost: 5 }]
    await flushMicrotasks()
    assert.equal(count, 2)
    off()
  })

  test(mode + ' store keeps subclass overrides independent of the defining class', async () => {
    const Project = await fixture(program)
    class Alternate extends Project {
      get cost() {
        return this.draft.length
      }
    }
    const project = new Alternate()
    const d = createDisposer(),
      values: number[] = []
    withTracking(d, project, () => values.push(project.total))
    project.draft = 'abc'
    await flushMicrotasks()
    assert.deepEqual(values, [0, 6])
    d.dispose()
  })
}

test('dynamic reads, escaping this, impure methods, global inputs and cycles remain conservative', () => {
  const header = `import {Store} from '@geajs/core'
  let value = 0
  class Project extends Store {
    draft = ''
    tasks: Task[] = []
    matcher = {}
    cost() { return this.tasks.length }
    get a(){return this.b}
    get b(){return this.a}
    get derived() { `
  for (const body of [
    'return this[value]',
    'return this.draft + value',
    'return this.cost()',
    'return String(this)',
    'return ++this.tasks[0].cost',
    'return this.tasks.reverse()',
    'return this.a',
    'const project=this;return project.draft',
    'return this.tasks.filter(external)',
    'return this.tasks.sort()',
    'return this.matcher.filter(x=>x)',
    'return this.matcher.trim()',
    'return this.tasks.filter(this.matcher)',
    'return this.tasks[0].filter(x=>x)',
  ]) {
    const result = transformCompiledStoreModule(header + body + '} } export default new Project()')
    assert.doesNotMatch(result?.code ?? '', /GEA_GETTER_DEPS/, body)
  }
  assert.doesNotMatch(transformCompiledStoreModule(source, '/project.ts', undefined, true)!.code, /GEA_GETTER_DEPS/)
  assert.doesNotMatch(
    transformCompiledStoreModule('const GEA_GETTER_DEPS=1;' + source)!.code,
    /static \[GEA_GETTER_DEPS\]/,
  )
})
