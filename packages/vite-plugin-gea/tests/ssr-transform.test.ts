import assert from 'node:assert/strict'
import test from 'node:test'

import { transformFile } from '../src/closure-codegen/transform.ts'

test('root component in .map() compiles into inline keyed-list mounting', () => {
  const source = `
    import { Component } from '@geajs/core'
    import todoStore from './todo-store'
    import TodoItem from './components/TodoItem'

    export default class TodoApp extends Component {
      template() {
        return (
          <div class="todo-app">
            <ul>
              {todoStore.todos.map((todo) => (
                <TodoItem key={todo.id} todo={todo} />
              ))}
            </ul>
          </div>
        )
      }
    }
  `

  const output = transformFile(source, '/virtual/test-component.jsx')

  assert.equal(output.changed, true)
  assert.deepEqual(output.rewritten, ['TodoApp'])
  assert.doesNotMatch(output.code, /keyedListSimple\(/)
  assert.doesNotMatch(output.code, /keyedList\(/)
  assert.doesNotMatch(output.code, /_rescue/)
  assert.match(output.code, /mount\(TodoItem/)
  // The list of the runtime whose rows follow their item shows it, by the key as it is written.
  assert.match(output.code, /itemRows\(\w+, null, todoStore, "todos", \(todo, \w+\) => todo\.id, /)
  assert.doesNotMatch(output.code, /__kl_/)
})
