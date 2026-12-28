/**
 * Shared document listener behind every delegate helper (issue #111).
 *
 * Handlers stashed by `delegateClick`, `delegateEvent` and `delegateEventFast`
 * run in one walk: innermost first, every handler on the path, stopped by
 * `stopPropagation()`. Non-bubbling types only run the target's handler, and
 * so does an event that does not bubble of a type that is heard both ways.
 * A type the browser always sends bubbling has one listener, on the way up.
 */
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { createDisposer } from '../../src/runtime/disposer'
import { delegateOn, ensureDelegate, eventRow, rowClickHandler } from '../../src/runtime/delegate-dispatch'
import { GEA_DOM_ITEM } from '../../src/runtime/keyed-list-symbols'
import { delegateClick } from '../../src/runtime/delegate-click'
import { delegateEvent } from '../../src/runtime/delegate-event'
import { delegateEventFast } from '../../src/runtime/delegate-event-fast'

function tree(): { root: HTMLElement; outer: HTMLElement; inner: HTMLElement } {
  const root = document.createElement('div')
  const outer = document.createElement('div')
  const inner = document.createElement('span')
  outer.appendChild(inner)
  root.appendChild(outer)
  document.body.appendChild(root)
  return { root, outer, inner }
}

function click(el: Element): void {
  el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
}

it('upgrades a click-only document without more listeners, including during propagation', () => {
  const { root, outer, inner } = tree()
  const original = document.addEventListener
  const log: string[] = []
  let listeners = 0
  try {
    document.addEventListener = function (...args: Parameters<Document['addEventListener']>) {
      if (args[0] === 'click') listeners++
      return original.call(this, ...args)
    }
    delegateClick(root, [
      [
        inner,
        () => {
          log.push('child')
          delegateEvent(
            root,
            'click',
            [
              [
                outer,
                (e) => {
                  assert.equal(e.currentTarget, outer)
                  log.push('parent')
                },
              ],
            ],
            createDisposer(),
          )
        },
      ],
    ])
    // A click always bubbles: one listener, for its way up.
    assert.equal(listeners, 1)
    click(inner)
    delegateClick(root, [[root, () => log.push('root')]])
    click(inner)
    assert.equal(listeners, 1)
    assert.deepEqual(log, ['child', 'parent', 'child', 'parent', 'root'])
  } finally {
    document.addEventListener = original
    root.remove()
  }
})

it('installs one listener for a type that always or never bubbles, and two for any other', () => {
  const { root } = tree()
  const original = document.addEventListener
  const installed: Record<string, boolean[]> = {}
  try {
    document.addEventListener = function (...args: Parameters<Document['addEventListener']>) {
      ;(installed[args[0]] ??= []).push(args[2] === true)
      return original.call(this, ...args)
    }
    // What the runtime works out from the name, for a handler that came in a spread.
    for (const type of ['wheel', 'keyup', 'pointerleave', 'canplay', 'my-own']) ensureDelegate(root, type)
    // What the compiler passes for a handler it wrote out.
    delegateOn(root, 'dragover')
    delegateOn(root, 'ended', 2)
    delegateOn(root, 'pointerenter', 1)
    // `true` marks a listener for the way down.
    assert.deepEqual(installed, {
      wheel: [false],
      keyup: [false],
      pointerleave: [true],
      canplay: [false, true],
      'my-own': [false, true],
      dragover: [false],
      ended: [false, true],
      pointerenter: [true],
    })
  } finally {
    document.addEventListener = original
    root.remove()
  }
})

it('restores the outer event path after a nested click detaches the row', () => {
  const { root, outer, inner } = tree()
  const second = document.createElement('button')
  root.appendChild(second)
  const log: (Node | null)[] = []
  try {
    Object.assign(outer, { [GEA_DOM_ITEM]: { key: 'main' } })
    Object.assign(second, { [GEA_DOM_ITEM]: { key: 'nested' } })
    delegateClick(root, [
      [
        inner,
        (e) => {
          inner.remove()
          click(second)
          log.push(eventRow(e))
        },
      ],
      [second, (e) => log.push(eventRow(e))],
    ])
    click(inner)
    assert.deepEqual(log, [second, outer])
  } finally {
    root.remove()
  }
})

it('stays on the retargeted path when a click leaves a shadow root', () => {
  const { root, outer } = tree()
  const shadow = outer.attachShadow({ mode: 'open' })
  const control = document.createElement('button')
  shadow.appendChild(control)
  const log: string[] = []
  try {
    delegateClick(root, [
      [control, () => log.push('internal')],
      [outer, () => log.push('host')],
    ])
    control.dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true }))
    assert.deepEqual(log, ['host'])
  } finally {
    root.remove()
  }
})

describe('delegate dispatch – bubbling across helpers', () => {
  it('runs every click handler innermost first, whichever helper stashed it', () => {
    const { root, outer, inner } = tree()
    const log: string[] = []
    try {
      delegateEvent(root, 'click', [[outer, () => log.push('outer')]], createDisposer())
      delegateClick(root, [[inner, () => log.push('inner')]])
      delegateEventFast(root, 'click', [[root, () => log.push('root')]], createDisposer())
      click(inner)
      assert.deepEqual(log, ['inner', 'outer', 'root'])
    } finally {
      root.remove()
    }
  })

  it('stopPropagation in one helper stops handlers stashed by another', () => {
    const { root, outer, inner } = tree()
    const log: string[] = []
    try {
      delegateClick(root, [[outer, () => log.push('outer')]])
      delegateEvent(
        root,
        'click',
        [
          [
            inner,
            (e) => {
              e.stopPropagation()
              log.push('inner')
            },
          ],
        ],
        createDisposer(),
      )
      click(inner)
      assert.deepEqual(log, ['inner'])
    } finally {
      root.remove()
    }
  })

  it('sets currentTarget per element and restores it between handlers', () => {
    const { root, outer, inner } = tree()
    const seen: Array<EventTarget | null> = []
    try {
      delegateEvent(
        root,
        'click',
        [
          [inner, (e) => seen.push(e.currentTarget)],
          [outer, (e) => seen.push(e.currentTarget)],
        ],
        createDisposer(),
      )
      click(inner)
      assert.deepEqual(seen, [inner, outer])
    } finally {
      root.remove()
    }
  })

  it('keeps walking the original path when a handler detaches its own subtree', () => {
    const { root, outer, inner } = tree()
    const log: string[] = []
    try {
      delegateClick(root, [
        [
          inner,
          () => {
            outer.remove()
            log.push('inner')
          },
        ],
        [outer, () => log.push('outer')],
        [root, () => log.push('root')],
      ])
      click(inner)
      assert.deepEqual(log, ['inner', 'outer', 'root'])
    } finally {
      root.remove()
    }
  })

  it('bubbles non-click types the same way', () => {
    const { root, outer, inner } = tree()
    const log: string[] = []
    try {
      delegateEvent(root, 'keydown', [[outer, () => log.push('outer'), false]], createDisposer())
      delegateEvent(root, 'keydown', [[inner, () => log.push('inner')]], createDisposer())
      inner.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'a' }))
      assert.deepEqual(log, ['inner', 'outer'])
    } finally {
      root.remove()
    }
  })
})

// `<button click={a} onClick={this.b}>` stashes `a` in `__on_click` and `b` in
// `__onct_click` on the same element: two listeners on one element.
describe('delegate dispatch – several handlers on one element', () => {
  function twoOnInner(first: (e: Event) => void): { root: HTMLElement; inner: HTMLElement; log: string[] } {
    const { root, outer, inner } = tree()
    const log: string[] = []
    delegateEvent(
      root,
      'click',
      [
        [
          inner,
          (e) => {
            log.push('a')
            first(e)
          },
          false,
        ],
        [inner, (e) => log.push('b:' + (e.currentTarget as Element).tagName)],
        [outer, () => log.push('outer')],
      ],
      createDisposer(),
    )
    return { root, inner, log }
  }

  it('runs all of them, then the ancestors', () => {
    const { root, inner, log } = twoOnInner(() => {})
    try {
      click(inner)
      assert.deepEqual(log, ['a', 'b:SPAN', 'outer'])
    } finally {
      root.remove()
    }
  })

  it('stopPropagation still runs the rest on the same element', () => {
    const { root, inner, log } = twoOnInner((e) => e.stopPropagation())
    try {
      click(inner)
      assert.deepEqual(log, ['a', 'b:SPAN'])
    } finally {
      root.remove()
    }
  })

  it('stopImmediatePropagation skips the rest on the same element and the ancestors', () => {
    let seen: Event | undefined
    const { root, inner, log } = twoOnInner((e) => {
      seen = e
      e.stopImmediatePropagation()
    })
    try {
      click(inner)
      assert.deepEqual(log, ['a'])
      assert.equal(Object.getOwnPropertyDescriptor(seen!, 'stopImmediatePropagation'), undefined)
    } finally {
      root.remove()
    }
  })

  it('stopImmediatePropagation still stops document listeners added after Gea', () => {
    const { root, inner, log } = twoOnInner((e) => e.stopImmediatePropagation())
    const late = () => log.push('late')
    document.addEventListener('click', late)
    try {
      click(inner)
      assert.deepEqual(log, ['a'])
    } finally {
      document.removeEventListener('click', late)
      root.remove()
    }
  })
})

describe('delegate dispatch – non-bubbling types', () => {
  for (const type of ['focus', 'blur', 'mouseenter', 'mouseleave', 'scroll']) {
    it(`runs only the target's own ${type} handler, never an ancestor's`, () => {
      const { root, outer, inner } = tree()
      const log: string[] = []
      try {
        delegateEvent(root, type, [[outer, () => log.push('outer')]], createDisposer())
        inner.dispatchEvent(new Event(type, { bubbles: false }))
        assert.deepEqual(log, [])
        outer.dispatchEvent(new Event(type, { bubbles: false }))
        assert.deepEqual(log, ['outer'])
        delegateEvent(root, type, [[inner, () => log.push('inner')]], createDisposer())
        log.length = 0
        inner.dispatchEvent(new Event(type, { bubbles: false }))
        assert.deepEqual(log, ['inner'])
      } finally {
        root.remove()
      }
    })
  }
})

describe('delegate dispatch – a type the browser always sends bubbling', () => {
  for (const type of ['input', 'click', 'keydown', 'change']) {
    it(`hears a ${type} event on its way up only: one made without \`bubbles\` is not heard`, () => {
      const { root, outer, inner } = tree()
      const log: string[] = []
      try {
        delegateEvent(
          root,
          type,
          [
            [outer, () => log.push('outer')],
            [inner, () => log.push('inner')],
          ],
          createDisposer(),
        )
        inner.dispatchEvent(new Event(type))
        assert.deepEqual(log, [])
        inner.dispatchEvent(new Event(type, { bubbles: true }))
        assert.deepEqual(log, ['inner', 'outer'])
      } finally {
        root.remove()
      }
    })
  }
})

describe('delegate dispatch – an event that does not bubble, of a type that is heard both ways', () => {
  for (const type of ['load', 'toggle', 'made-up']) {
    it(`runs the target's own ${type} handler, and an ancestor's only when the event bubbles`, () => {
      const { root, outer, inner } = tree()
      const log: string[] = []
      try {
        delegateEvent(
          root,
          type,
          [
            [outer, () => log.push('outer')],
            [inner, () => log.push('inner')],
          ],
          createDisposer(),
        )
        inner.dispatchEvent(new Event(type))
        assert.deepEqual(log, ['inner'])
        log.length = 0
        inner.dispatchEvent(new Event(type, { bubbles: true }))
        assert.deepEqual(log, ['inner', 'outer'])
      } finally {
        root.remove()
      }
    })
  }
})

it('coalesces nested delegated work until the outer trusted handler exits', async () => {
  const { scheduleEventFlush } = await import('../../src/runtime/delegate-dispatch')
  const { root, outer, inner } = tree()
  const order: string[] = []
  let dispatch!: (e: Partial<Event>) => void
  const type = 'test-batch'
  const original = document.addEventListener
  try {
    // The type is one the runtime does not know: it is heard both ways.
    // The listener for the way up is the one that is driven here.
    document.addEventListener = ((name: string, handler: typeof dispatch, down?: boolean) => {
      assert.equal(name, type)
      if (!down) dispatch = handler
    }) as typeof original
    ensureDelegate(root, type)
    Object.assign(inner, {
      ['__on_' + type]: () => {
        scheduleEventFlush(() => order.push('first'))
        dispatch({ target: outer, isTrusted: false })
        order.push('inner')
      },
    })
    Object.assign(outer, {
      ['__on_' + type]: () => {
        scheduleEventFlush(() => order.push('other'))
      },
    })
    dispatch({ target: inner, isTrusted: true, cancelBubble: true })
    assert.deepEqual(order, ['inner', 'first', 'other'])
    order.length = 0
    dispatch({ target: outer, isTrusted: false })
    assert.deepEqual(order, [])
    await Promise.resolve()
    assert.deepEqual(order, ['other'])
  } finally {
    document.addEventListener = original
    root.remove()
  }
})

it('resolves a nested list item from the element that owns each bubbling handler', () => {
  const { root, outer, inner } = tree()
  const button = document.createElement('button')
  inner.appendChild(button)
  try {
    Object.assign(outer, { [GEA_DOM_ITEM]: { key: 'parent' } })
    Object.assign(inner, { [GEA_DOM_ITEM]: { key: 'child' } })
    const log: (Node | null)[] = []
    delegateClick(root, [
      [button, (e) => log.push(eventRow(e))],
      [outer, (e) => log.push(eventRow(e))],
    ])
    click(button)
    assert.equal(log[0], inner)
    assert.equal(log[1] === outer, true, 'the outer handler needs its own row')
  } finally {
    root.remove()
  }
})

it('resolves a focus event independently of a bubbling click on the same target', () => {
  const { root, outer, inner } = tree()
  const log: (Node | null)[] = []
  try {
    Object.assign(outer, { [GEA_DOM_ITEM]: { key: 'parent' } })
    Object.assign(inner, { [GEA_DOM_ITEM]: { key: 'child' } })
    delegateEvent(root, 'focus', [[inner, (e) => log.push(eventRow(e))]], createDisposer())
    delegateClick(root, [
      [
        outer,
        (e) => {
          inner.dispatchEvent(new Event('focus', { bubbles: false }))
          log.push(eventRow(e))
        },
      ],
    ])
    click(inner)
    assert.equal(log[0] === inner, true, 'focus belongs to the target')
    assert.equal(log[1] === outer, true, 'the click still belongs to the outer row')
  } finally {
    root.remove()
  }
})

it('dispatches the cloned action on the captured path after its target leaves the row', () => {
  const { root, outer, inner } = tree()
  try {
    Object.assign(root, { [GEA_DOM_ITEM]: { key: 'a' } })
    outer.setAttribute('data-gea-click', '7')
    const hits: Node[] = []
    const action = rowClickHandler({
      7: (event, row) => {
        assert.equal(event.target, inner)
        hits.push(row)
      },
    })
    delegateClick(root, [
      [inner, () => inner.remove()],
      [root, action],
    ])
    click(inner)
    assert.deepEqual(hits, [root])
    outer.setAttribute('data-gea-click', '42')
    click(outer)
    assert.equal(hits.length, 1)
  } finally {
    root.remove()
  }
})

it('locates the correct row when a different document delegate invokes the shared action', () => {
  const { root, outer, inner } = tree()
  const hits: Node[] = []
  try {
    outer.setAttribute('data-gea-click', '2')
    const action = rowClickHandler({ 2: (_, row) => hits.push(row) })
    Object.assign(root, { __gc: action, [GEA_DOM_ITEM]: { key: 'owner' } })
    root.addEventListener('click', (event) => {
      event.stopPropagation()
      action(event)
    })
    click(inner)
    assert.deepEqual(hits, [root])
  } finally {
    root.remove()
  }
})

it('matches only click handlers and row boundaries owned by the nodes on the path', () => {
  const { root, outer, inner } = tree()
  const hits: string[] = []
  try {
    const proto = Object.create(Object.getPrototypeOf(inner))
    proto.__gc = () => hits.push('inherited')
    proto[GEA_DOM_ITEM] = { key: 'inherited' }
    Object.setPrototypeOf(inner, proto)
    inner.setAttribute('data-gea-click', '1')
    Object.defineProperty(outer, 'hasOwnProperty', { value: null })
    const action = rowClickHandler({ 1: () => hits.push('own') })
    delegateClick(root, [[outer, action]])
    click(inner)
    assert.deepEqual(hits, ['own'])

    Object.assign(inner, { [GEA_DOM_ITEM]: { key: 'nested' } })
    click(inner)
    assert.deepEqual(hits, ['own'])
    Object.assign(inner, { [GEA_DOM_ITEM]: undefined })
    click(inner)
    assert.deepEqual(hits, ['own', 'own'])
  } finally {
    root.remove()
  }
})
