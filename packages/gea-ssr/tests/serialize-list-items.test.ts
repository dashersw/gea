import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { Component, GEA_CREATE_TEMPLATE, Store } from '@geajs/core'
import { keyedList } from '@geajs/core/compiler-runtime'
import { handleRequest } from '../src/handle-request.ts'
import { serializeStores } from '../src/serialize.ts'

// Lists over a prop or an expression (`items.map()`, `store.todos.slice().map()`)
// compile to `keyedList`, which marks store items with this symbol when it mounts
// a row. devalue rejects plain objects with symbol keys.
const DIRTY = Symbol.for('gea.d.dirty')

function roundTrip(store: Record<string, unknown>): any {
  return new Function('return ' + serializeStores([store], { S: store }))().S
}

describe('serializeStores – items marked by the list runtime', () => {
  it('responds with the list and its state when a page renders `.slice().map()` over store objects', async () => {
    const todoStore = new Store({ todos: [] as { id: number; text: string }[] }) as any
    class TodoList extends Component {
      [GEA_CREATE_TEMPLATE](d: any): Node {
        const ul = document.createElement('ul')
        const anchor = document.createComment('')
        ul.appendChild(anchor)
        keyedList<{ id: number; text: string }>({
          container: ul,
          anchor,
          disposer: d,
          root: this,
          path: () => todoStore.todos.slice(0, 5),
          key: (todo) => todo.id,
          createEntry: (todo) => {
            const element = document.createElement('li')
            element.textContent = todo.text
            return { key: todo.id, item: todo, element }
          },
          patchEntry: () => {},
        })
        return ul
      }
    }
    const handler = handleRequest(TodoList, {
      async onBeforeRender() {
        todoStore.todos = [
          { id: 1, text: 'Write docs' },
          { id: 2, text: 'Ship it' },
        ]
      },
      storeRegistry: { TodoStore: todoStore },
    })

    const response = await handler(new Request('http://localhost/'))
    const html = await response.text()

    assert.equal(response.status, 200)
    assert.ok(html.includes('<li>Write docs</li><li>Ship it</li>'), html)
    assert.ok(html.includes('{TodoStore:{todos:[{id:1,text:"Write docs"},{id:2,text:"Ship it"}]}}'), html)
  })

  it('drops symbol keys at any depth without changing the store', () => {
    const item = { id: 1, tags: [{ name: 'a', [DIRTY]: false }], [DIRTY]: true }
    const parsed = roundTrip({ nested: { items: [item] } })
    assert.deepEqual(parsed, { nested: { items: [{ id: 1, tags: [{ name: 'a' }] }] } })
    assert.equal(item[DIRTY], true)
  })

  it('keeps repeated and circular references, also through Map and Set', () => {
    const item: Record<PropertyKey, unknown> = { id: 1, [DIRTY]: false }
    item.self = item
    const parsed = roundTrip({ items: [item], selected: item, byId: new Map([[1, item]]), open: new Set([item]) })
    assert.deepEqual(Object.keys(parsed.selected), ['id', 'self'])
    assert.equal(parsed.items[0], parsed.selected)
    assert.equal(parsed.selected.self, parsed.selected)
    assert.equal(parsed.byId.get(1), parsed.selected)
    assert.ok(parsed.open.has(parsed.selected))
  })

  it('still rejects nested __proto__ keys and class instances', () => {
    assert.throws(() => roundTrip({ data: JSON.parse('{"__proto__":{"admin":true}}') }), /__proto__/)
    assert.throws(() => roundTrip({ data: new (class Point {})() }), /non-POJOs/)
  })
})
