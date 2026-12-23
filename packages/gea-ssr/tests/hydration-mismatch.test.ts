import { describe, it, beforeEach, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { JSDOM } from 'jsdom'
import { detectHydrationMismatch } from '../src/mismatch.ts'

let dom: JSDOM
let previousDocument: unknown

beforeEach(() => {
  dom = new JSDOM('<!DOCTYPE html><html><body><div id="app"></div></body></html>')
  previousDocument = globalThis.document
  Object.defineProperty(globalThis, 'document', {
    value: dom.window.document,
    writable: true,
    configurable: true,
  })
})

afterEach(() => {
  Object.defineProperty(globalThis, 'document', {
    value: previousDocument,
    writable: true,
    configurable: true,
  })
  dom?.window?.close()
})

describe('detectHydrationMismatch', () => {
  it('returns null when HTML matches', () => {
    const element = document.getElementById('app')!
    element.innerHTML = '<div><p>hello</p></div>'
    const result = detectHydrationMismatch(element, '<div><p>hello</p></div>')
    assert.equal(result, null)
  })

  it('returns mismatch info when HTML differs', () => {
    const element = document.getElementById('app')!
    element.innerHTML = '<div><p>server</p></div>'
    const result = detectHydrationMismatch(element, '<div><p>client</p></div>')
    assert.notEqual(result, null)
    assert.ok(result!.server.includes('server'))
    assert.ok(result!.client.includes('client'))
  })

  it('normalizes whitespace for comparison', () => {
    const element = document.getElementById('app')!
    element.innerHTML = '<div>  <p>hello</p>  </div>'
    const result = detectHydrationMismatch(element, '<div><p>hello</p></div>')
    assert.equal(result, null, 'whitespace differences should be ignored')
  })

  it('ignores attribute order and extra spaces between class tokens', () => {
    const element = document.getElementById('app')!
    element.innerHTML = '<a class="link active" href="/" id="0">Home</a>'
    const client = '<a id="0" href="/" class="link  active ">Home</a>'
    assert.equal(detectHydrationMismatch(element, client), null)
  })

  it('still reports changed attributes, classes and text when attributes are reordered', () => {
    const element = document.getElementById('app')!
    element.innerHTML = '<a class="link active" href="/">Home</a>'
    for (const client of [
      '<a href="/login" class="link active">Home</a>',
      '<a href="/" class="link">Home</a>',
      '<a href="/" class="link active">Login</a>',
    ]) {
      assert.deepEqual(detectHydrationMismatch(element, client), { server: element.innerHTML, client })
    }
  })

  // The server's DOM writes a control's value into the markup. The browser
  // keeps it in a property, where `innerHTML` cannot see it.
  it('accepts form values the client holds in properties', () => {
    const app = document.getElementById('app')!
    app.innerHTML =
      '<input><input><input type="checkbox"><textarea></textarea>' +
      '<select><option value="a">A</option><option value="b">B</option></select>'
    const [name, empty] = app.querySelectorAll('input')
    name.value = 'Ada'
    empty.value = ''
    app.querySelector('textarea')!.value = 'Notes'
    app.querySelector('select')!.value = 'b'
    const server =
      '<input value="Ada"><input value=""><input type="checkbox"><textarea>Notes</textarea>' +
      '<select><option value="a">A</option><option value="b" selected="">B</option></select>'
    assert.equal(detectHydrationMismatch({ innerHTML: server }, app), null)
  })

  it('still reports a form value that differs', () => {
    const app = document.getElementById('app')!
    const cases: [server: string, mount: () => void][] = [
      [
        '<input value="Ada">',
        () => {
          app.innerHTML = '<input>'
          app.querySelector('input')!.value = 'Grace'
        },
      ],
      [
        '<textarea>Notes</textarea>',
        () => {
          app.innerHTML = '<textarea></textarea>'
          app.querySelector('textarea')!.value = 'Other'
        },
      ],
      [
        '<select><option value="a">A</option><option value="b" selected="">B</option></select>',
        () => {
          app.innerHTML = '<select><option value="a">A</option><option value="b">B</option></select>'
          app.querySelector('select')!.value = 'a'
        },
      ],
    ]
    for (const [server, mount] of cases) {
      mount()
      assert.deepEqual(detectHydrationMismatch({ innerHTML: server }, app), { server, client: app.innerHTML })
    }
  })

  it('accepts the same inline style written differently', () => {
    const app = document.getElementById('app')!
    app.innerHTML = '<p>styled</p><p>hidden</p><p>shown</p>'
    const [styled, hidden, shown] = app.querySelectorAll('p')
    styled.style.color = 'red'
    styled.style.marginTop = '4px'
    hidden.style.display = 'none'
    // `visible={true}` clears the property and leaves an empty attribute behind.
    shown.style.display = 'none'
    shown.style.display = ''
    assert.equal(shown.getAttribute('style'), '')
    const server = '<p style="color:red;margin-top:4px">styled</p><p style="display:none">hidden</p><p>shown</p>'
    assert.equal(detectHydrationMismatch({ innerHTML: server }, app), null)
  })

  it('still reports a style that differs', () => {
    const app = document.getElementById('app')!
    app.innerHTML = '<p>hidden</p>'
    const server = '<p style="display:none">hidden</p>'
    assert.deepEqual(detectHydrationMismatch({ innerHTML: server }, app), { server, client: '<p>hidden</p>' })
    app.querySelector('p')!.style.color = 'blue'
    const red = '<p style="color:red">hidden</p>'
    assert.deepEqual(detectHydrationMismatch({ innerHTML: red }, app), { server: red, client: app.innerHTML })
  })

  it('treats an empty class or style attribute as absent', () => {
    const app = document.getElementById('app')!
    app.innerHTML = '<p class="" style="">text</p>'
    assert.equal(detectHydrationMismatch({ innerHTML: '<p>text</p>' }, app), null)
  })

  // Streamed nodes are moved, not rendered, so they are the same on both
  // sides. A control edited before hydration would otherwise read as a mismatch.
  it('leaves streamed placeholder content out of the comparison', () => {
    const app = document.getElementById('app')!
    const server = '<h1 style="color:red">Title</h1><div id="slot"><input value="initial"></div>'
    app.innerHTML = '<h1 style="color: red;">Title</h1><div id="slot"><input value="initial"></div>'
    app.querySelector('input')!.value = 'edited before hydration'
    assert.notEqual(detectHydrationMismatch({ innerHTML: server }, app), null)
    assert.equal(detectHydrationMismatch({ innerHTML: server }, app, ['slot']), null)

    app.querySelector('h1')!.textContent = 'Other'
    assert.notEqual(detectHydrationMismatch({ innerHTML: server }, app, ['slot']), null, 'the rest is still compared')
  })
})
