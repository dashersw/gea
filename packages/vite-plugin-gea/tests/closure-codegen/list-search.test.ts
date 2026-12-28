import assert from 'node:assert/strict'
import test from 'node:test'
import { flushMicrotasks } from '../../../../tests/helpers/jsdom-setup'
import { transformCompiledStoreModule } from '../../src/closure-codegen/transform/transform-store.ts'
import { buildEvalPrelude, mergeEvalBindings, transformGeaSourceToEvalBody } from '../helpers/compile'

const source = `import { Store } from '@geajs/core'
interface Task { token: number; active: boolean }
export class Work extends Store {
  tasks: Task[] = []
  get count() { return this.tasks.length }
  task(token: number) { return this.tasks.find(task => task.token === token) }
  position(token: number) { return this.tasks.findIndex(task => task.token === token) }
  toggle(token: number) {
    const task = this.task(token)
    if (task) task.active = !task.active
  }
}
export default new Work()`

test('only the matching row gets a proxy and its writes still reach observers', async () => {
  for (const program of [
    source,
    source.replace('get count()', 'remove(i: number) { this.tasks.splice(i, 1) } get count()'),
  ]) {
    const output = transformCompiledStoreModule(program)
    assert.equal(output?.code.match(/findStoreRow\(/g)?.length, 2)
    const code = await transformGeaSourceToEvalBody(program, '/work.ts')
    const bindings = mergeEvalBindings({})
    const work = new Function(
      ...Object.keys(bindings),
      buildEvalPrelude() + code.replace('export default new Work()', 'return new Work()'),
    )(...Object.values(bindings))
    work.tasks = Array.from({ length: 50 }, (_, token) => ({ token, active: false }))
    let notices = 0
    work.observe('tasks', () => notices++)
    const Native = globalThis.Proxy
    let proxies = 0
    const list = work.tasks
    try {
      globalThis.Proxy = new Native(Native, {
        construct(target, args) {
          proxies++
          return Reflect.construct(target, args)
        },
      })
      assert.equal(work.task(60), undefined)
      assert.equal(work.position(49), 49)
      assert.equal(work.position(-1), -1)
      assert.equal(proxies, 0)
      work.toggle(49)
      assert.equal(proxies, 1)
      assert.equal(work.task(49), list[49])
      assert.equal(list[49].active, true)
    } finally {
      globalThis.Proxy = Native
    }
    await flushMicrotasks()
    assert.equal(notices, 1)
    assert.equal(work.count, 50)
  }
})

test('only optimize direct scalar equality on an array field inside the store method', () => {
  const predicate = 'task => task.token === token'
  for (const program of [
    source.replaceAll(predicate, 'task => task.token === this.count'),
    source.replaceAll(predicate, 'task => task["token"] === token'),
    source.replaceAll(predicate, 'task => log(task) && task.token === token'),
    source.replaceAll(predicate, 'task => task.token === task'),
    source.replaceAll(predicate, 'async task => task.token === token'),
    source.replaceAll('token: number', 'token: object'),
    source.replaceAll('tasks: Task[] = []', 'tasks = factory()'),
    'const findStoreRow = 1;\n' + source,
  ]) {
    const output = transformCompiledStoreModule(program)
    assert.ok(output?.changed)
    assert.doesNotMatch(output.code, /findStoreRow\(/)
  }
  assert.doesNotMatch(transformCompiledStoreModule(source, '/work.ts', undefined, true)!.code, /findStoreRow\(/)
})

test('private list stores compile the same lookups and retain the original method in the IR', async () => {
  const local = source
    .replace('export class Work', 'class Work')
    .replace('get count() { return this.tasks.length }', 'active = false')
  const result = transformCompiledStoreModule(local)!
  assert.match(result.code, /__commitRows/)
  assert.equal(result.code.match(/findStoreRow\(/g)?.length, 2)
  assert.equal(result.ir?.runtimeBase, 'lean')
  assert.deepEqual(result.irs, [result.ir])
  assert.doesNotMatch(JSON.stringify(result.ir?.methods), /findStoreRow/)
  const code = await transformGeaSourceToEvalBody(local, '/private.ts')
  const bindings = mergeEvalBindings({})
  const work = new Function(
    ...Object.keys(bindings),
    buildEvalPrelude() + code.replace('export default __store', 'return __store'),
  )(...Object.values(bindings))
  work.tasks = [
    { token: 1, active: false },
    { token: 2, active: false },
  ]
  assert.equal(work.task(2), work.tasks[1])
  assert.equal(work.position(2), 1)
  work.toggle(2)
  assert.equal(work.tasks[1].active, true)
})

test('getter searches retain their evaluation order, scalar dependencies and reactive result', async () => {
  const program = source.replace(
    'get count()',
    `
    selected: number | null = null
    get active() { return this.tasks.find(task => task.token === this.selected) }
    get count()`,
  )
  const output = transformCompiledStoreModule(program)!
  assert.equal(output.code.match(/findStoreRow\(/g)?.length, 3)
  const code = await transformGeaSourceToEvalBody(program, '/derived.ts')
  const bindings = mergeEvalBindings({})
  const work = new Function(
    ...Object.keys(bindings),
    buildEvalPrelude() + code.replace('export default new Work()', 'return new Work()'),
  )(...Object.values(bindings))
  work.selected = 2
  work.tasks = [
    { token: 1, active: false },
    { token: 2, active: false },
  ]
  // Proxies are cached by root property. Derived values and direct reads
  // have separate subscriptions to the same underlying record.
  const raw = bindings.GEA_PROXY_RAW as symbol
  assert.equal(work.active, work.active)
  assert.equal(work.active[raw], work.tasks[1][raw])
  work.active.active = true
  assert.equal(work.tasks[1].active, true)
  const changes: number[] = []
  const off = work.observe('active', (task: { token: number }) => changes.push(task.token))
  work.selected = 1
  await flushMicrotasks()
  assert.deepEqual(changes, [1])
  off()
  let reads = 0
  work.tasks = []
  Object.defineProperty(work, 'selected', {
    configurable: true,
    get() {
      reads++
      return 1
    },
  })
  assert.equal(work.active, undefined)
  assert.equal(reads, 0)
})

test('custom array search methods keep their receiver and result', async () => {
  const code = await transformGeaSourceToEvalBody(source, '/custom.ts')
  const bindings = mergeEvalBindings({})
  const work = new Function(
    ...Object.keys(bindings),
    buildEvalPrelude() + code.replace('export default new Work()', 'return new Work()'),
  )(...Object.values(bindings))
  work.tasks = [{ token: 1, active: false }]
  work.tasks.find = function () {
    return this[0]
  }
  assert.equal(work.task(99), work.tasks[0])
  work.tasks.findIndex = function () {
    return this.length
  }
  assert.equal(work.position(99), 1)
})

test('filtered counts read the list once, skip holes and stay reactive without allocating row proxies', async () => {
  const program = source.replace(
    'return this.tasks.length',
    'return this.tasks.filter(t => t.active && t.token !== 3).length',
  )
  assert.match(transformCompiledStoreModule(program)!.code, /countStoreRows\(/)
  const code = await transformGeaSourceToEvalBody(program, '/count.ts')
  const bindings = mergeEvalBindings({})
  const work = new Function(
    ...Object.keys(bindings),
    buildEvalPrelude() + code.replace('export default new Work()', 'return new Work()'),
  )(...Object.values(bindings))
  // The second place is a hole.
  // eslint-disable-next-line no-sparse-arrays
  work.tasks = [{ token: 1, active: true }, , { token: 3, active: true }, { token: 4, active: false }]
  const list = work.tasks
  const Native = globalThis.Proxy
  let constructed = 0
  try {
    globalThis.Proxy = new Native(Native, {
      construct(target, args) {
        constructed++
        return Reflect.construct(target, args)
      },
    })
    assert.equal(work.count, 1)
  } finally {
    globalThis.Proxy = Native
  }
  assert.equal(constructed, 0)
  const counts: number[] = []
  const off = work.observe('count', (x: number) => counts.push(x))
  list[3].active = true
  await flushMicrotasks()
  assert.deepEqual(counts, [2])
  off()
  list.filter = function () {
    return [1, 2, 3, 4]
  }
  assert.equal(work.count, 4)
})

test('filters exposing rows, reading an object operand or invoking application code retain native callbacks', () => {
  for (const expression of [
    'this.tasks.filter(t=>t.active)',
    'this.tasks.filter(t=>log(t)).length',
    'this.tasks.filter(t=>t.active===this.count).length',
    'this.tasks.filter(t=>t.active).length = 0',
  ]) {
    const program = source.replace('return this.tasks.length', 'return ' + expression)
    assert.doesNotMatch(transformCompiledStoreModule(program)!.code, /countStoreRows\(/)
  }
})

test('filtering a lean array back into its field only wraps rows when read', async () => {
  const remove = 'drop(token: number) { this.tasks = this.tasks.filter(t => t.token !== token) }'
  const program = source.replace('get count()', remove + ' get count()')
  const code = await transformGeaSourceToEvalBody(program, '/filter-write.ts')
  assert.match(code, /filterStoreRows\(this\.tasks/)
  const bindings = mergeEvalBindings({})
  const work = new Function(
    ...Object.keys(bindings),
    buildEvalPrelude() + code.replace('export default new Work()', 'return new Work()'),
  )(...Object.values(bindings))
  work.tasks = Array.from({ length: 50 }, (_, token) => ({ token, active: false }))
  const original = work.tasks
  const retained = original[1]
  let notices = 0
  work.observe('tasks', () => notices++)
  const Native = globalThis.Proxy
  let wrapped = 0
  try {
    globalThis.Proxy = new Native(Native, {
      construct(target, args) {
        if (!Array.isArray(args[0])) wrapped++
        return Reflect.construct(target, args)
      },
    })
    work.drop(0)
    assert.equal(wrapped, 0)
  } finally {
    globalThis.Proxy = Native
  }
  await flushMicrotasks()
  assert.equal(notices, 1)
  assert.equal(work.tasks[0], retained)
  assert.equal(original.length, 50)
  assert.equal(work.count, 49)
  retained.active = true
  await flushMicrotasks()
  assert.equal(notices, 2)
  assert.equal(work.tasks[0].active, true)
  const list = work.tasks
  let reads = 0
  Object.defineProperty(list, 'filter', {
    configurable: true,
    get() {
      reads++
      return function (this: any[]) {
        assert.equal(this, list)
        return [this[0]]
      }
    },
  })
  work.drop(-1)
  assert.equal(reads, 1)
  assert.equal(work.tasks.length, 1)
  assert.equal(work.tasks[0], retained)
})

test('filters preserve the public result when it can escape or the target does not unwrap rows', () => {
  for (const body of [
    'return this.tasks = this.tasks.filter(t => t.active)',
    'this.other = this.tasks.filter(t => t.active)',
    'this.tasks = this.tasks.filter(t => inspect(t))',
    'this.tasks = this.tasks.filter(t => t.active); this.tasks.splice(0, 1)',
  ]) {
    const program = source.replace('get count()', 'edit() { ' + body + ' } get count()')
    const result = transformCompiledStoreModule(program)
    assert.ok(result?.changed)
    assert.doesNotMatch(result.code, /filterStoreRows\(/)
  }
})

test('simple field assignments on arrays and dictionary entries retain observable changes without wrapping rows', async () => {
  const program = source.replace(
    'get count()',
    `
    groups: Record<string, Task[]> = {}
    setAll(value: boolean) { this.tasks.forEach(task => task.active = value) }
    complete(name: string) {
      const tasks = this.groups[name]
      if (tasks) tasks.forEach(task => { task.active = true })
    }
    get completed() { return this.tasks.filter(t => t.active).length }
    get count()`,
  )
  const code = await transformGeaSourceToEvalBody(program, '/groups.ts')
  assert.equal(code.match(/assignLeanRows\(/g)?.length, 2)
  const bindings = mergeEvalBindings({})
  const work = new Function(
    ...Object.keys(bindings),
    buildEvalPrelude() + code.replace('export default new Work()', 'return new Work()'),
  )(...Object.values(bindings))
  const tasks = Array.from({ length: 50 }, (_, token) => ({ token, active: token === 0 }))
  delete tasks[10]
  const group = [{ token: 88, active: false }]
  work.tasks = tasks
  work.groups = { east: group }
  const main = work.tasks
  const east = work.groups.east
  const edits: any[] = []
  const counts: number[] = []
  work.observe('', (_: unknown, changes: any[]) => edits.push(...changes))
  work.observe('completed', (value: number) => counts.push(value))
  const Native = globalThis.Proxy
  let proxies = 0
  try {
    globalThis.Proxy = new Native(Native, {
      construct(target, args) {
        proxies++
        return Reflect.construct(target, args)
      },
    })
    work.setAll(true)
    work.complete('east')
    assert.equal(proxies, 0)
    assert.equal(edits.length, 0)
  } finally {
    globalThis.Proxy = Native
  }
  await flushMicrotasks()
  assert.equal(edits.length, 49)
  assert.deepEqual(counts, [49])
  assert.equal(edits[0].row, tasks[1])
  assert.equal(edits[48].row, group[0])
  for (const [i, change] of edits.entries()) {
    assert.equal(change.target, work)
    assert.equal(change.type, 'update')
    assert.equal(change.field, 'active')
    assert.equal(change.previousValue, false)
    assert.equal(change.newValue, true)
    assert.deepEqual(change.pathParts, [i === 48 ? 'groups' : 'tasks'])
  }
  assert.equal(10 in main, false)
  assert.equal(east[0].active, true)
  work.setAll(true)
  work.complete('east')
  await flushMicrotasks()
  assert.equal(edits.length, 49)
  main[1].active = false
  await flushMicrotasks()
  assert.deepEqual(counts, [49, 48])
  main.forEach = function (callback: (row: unknown) => unknown) {
    assert.equal(this, main)
    assert.equal(callback(this[1]), true)
  }
  east.forEach = function (callback: (row: unknown) => unknown) {
    assert.equal(this, east)
    assert.equal(callback(this[0]), undefined)
  }
  work.setAll(true)
  work.complete('east')
  await flushMicrotasks()
  assert.equal(main[1].active, true)
})

test('row assignment skips callbacks that expose an item, have effects or reach another store', () => {
  for (const body of [
    'this.tasks.forEach(task => task.active = getFlag())',
    'this.tasks.forEach(task => { track(task); task.active = true })',
    'this.tasks.forEach((task, i) => task.token = i)',
    'this.tasks.forEach(task => task.origin = task)',
    'this.tasks.forEach(task => task.meta.active = true)',
    'other.tasks.forEach(task => task.active = true)',
    'this.tasks.forEach(task => task.active = true); this.tasks.pop()',
    'const assignLeanRows = 1; this.tasks.forEach(task => task.active = true)',
  ]) {
    const program = source.replace('get count()', 'edit() { ' + body + ' } get count()')
    const result = transformCompiledStoreModule(program)
    assert.ok(result?.changed)
    assert.doesNotMatch(result.code, /assignLeanRows\(/)
  }
})
