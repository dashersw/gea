import { GEA_DOM_ITEM } from './keyed-list-symbols'

/**
 * The single per-document listener behind every delegate helper.
 *
 * `delegateClick` (`__gc`), `delegateEvent` (`__on_*` / `__onct_*`) and
 * `delegateEventFast` (`__onf_*`) only differ in which expando slot they stash
 * a handler in. A click-only route reads just `__gc` until a different slot
 * is installed, then upgrades in place. Each event type still gets exactly
 * one document listener. Two listeners
 * for the same type would each run their own matches, and `stopPropagation()`
 * in one could never stop the other, since both sit on `document`.
 *
 * Bubbling types follow DOM order: walk from `e.target` towards the document,
 * run every handler found, and stop once a handler has called
 * `stopPropagation()`. Non-bubbling types only run the target's own handler,
 * just as a listener on that element would.
 *
 * Although the real DOM listener is on the document, `__onct_*` handlers see
 * element-local semantics: while one runs, `e.currentTarget` is the element
 * that owns it. The other slots hold handlers the compiler proved never read
 * `currentTarget`, so they skip that shadowing.
 */

type Handler = (e: Event) => void

// A Set keeps the membership test native under geatsc; a Record<string, true>
// computed access has no native plan and trips the boxed-equality guard.
const _NON_BUBBLING = new Set<string>(['blur', 'focus', 'mouseenter', 'mouseleave', 'scroll'])

// Every key is built at runtime, never written as a literal `.__gc` expando:
// geatsc would collect an anonymous record whose field is callable, which it
// has no representation for. See `delegate-click.ts`.
const _GC = '__' + 'gc'
const _INSTALLED = '__' + 'gd_'
const hasOwn = Object.prototype.hasOwnProperty

// Per-node handler stash and per-document flag, read through computed keys.
type HandlerStash = Record<string, Handler | undefined>
type Dispatch = (node: Node, e: Event) => boolean
type Route = { dispatch?: Dispatch }
type FlagStash = Record<string, Route | undefined>

// Click handlers are stored directly on the element. Most of the event path
// has no handler, so skip the prototype lookup on those nodes.
function clickHandler(node: EventTarget): Handler | undefined {
  if (hasOwn.call(node, _GC)) return (node as unknown as HandlerStash)[_GC]
}

function shadow(event: Event, key: string, value: unknown, writable = false) {
  const previous = Object.getOwnPropertyDescriptor(event, key)
  Object.defineProperty(event, key, { configurable: true, writable, value })
  return previous
}

function restore(event: Event, key: string, previous: PropertyDescriptor | undefined) {
  if (previous) Object.defineProperty(event, key, previous)
  else Reflect.deleteProperty(event, key)
}

function dispatchWithCurrentTarget(handler: Handler, event: Event, currentTarget: Element): void {
  const previous = shadow(event, 'currentTarget', currentTarget)
  try {
    handler(event)
  } finally {
    restore(event, 'currentTarget', previous)
  }
}

/** Run every handler `n` holds for this event type. Returns whether it held any. */
function runNode(n: Node, e: Event, click: boolean, on: string, ct: string, fast: string): boolean {
  const stash = n as unknown as HandlerStash
  const hg = click ? clickHandler(n) : undefined
  const h = stash[on]
  const hf = stash[fast]
  const hct = stash[ct]
  const direct = hg || h || hf
  if (direct) {
    if (hct || (hg && (h || hf)) || (h && hf)) runSeveral(n as Element, e, hg, h, hf, hct)
    else direct(e)
  } else if (hct) dispatchWithCurrentTarget(hct, e, n as Element)
  else return false
  return true
}

/**
 * Several slots on one element (`<button click={a} onClick={this.b}>`) act
 * like several listeners on it: `stopImmediatePropagation()` in one skips the
 * rest, `stopPropagation()` doesn't. The DOM keeps the immediate-stop flag
 * private, so watch the call while this element's handlers run. Single-slot
 * elements, the common case, never pay for this.
 */
function runSeveral(
  el: Element,
  e: Event,
  hg: Handler | undefined,
  h: Handler | undefined,
  hf: Handler | undefined,
  hct: Handler | undefined,
): void {
  let stopped = false
  const native = e.stopImmediatePropagation
  const own = shadow(
    e,
    'stopImmediatePropagation',
    () => {
      stopped = true
      native.call(e)
    },
    true,
  )
  try {
    if (hg) hg(e)
    if (h && !stopped) h(e)
    if (hf && !stopped) hf(e)
    if (hct && !stopped) dispatchWithCurrentTarget(hct, e, el)
  } finally {
    restore(e, 'stopImmediatePropagation', own)
  }
}

type Flush = (atEventEnd?: boolean) => void
type RowNode = Node & { [GEA_DOM_ITEM]?: unknown }
// Only the matching event can read the saved path. A focus or scroll event
// on the same target may run synchronously inside a click handler.
let bubblingEvent: Event | undefined
let eventPath: RowNode[]
let ownerIndex = 0

// Shared handlers can reuse the path captured for delegation. Outside of
// dispatch (including non-bubbling events), walk from the supplied target.
// An outer handler must skip row roots owned by nested lists below it.
export function eventRow(event: Event): Node | null {
  if (event === bubblingEvent) {
    const path = eventPath
    for (let i = ownerIndex; i < path.length; i++) if (path[i][GEA_DOM_ITEM] !== undefined) return path[i]
    return null
  }
  let n = event.target as Node | null
  while (n && (n as RowNode)[GEA_DOM_ITEM] === undefined) n = n.parentNode
  return n
}

// Cloneable markers identify only the compiler-selected action, never a
// global handler. Walk the captured path from this row towards the target
// so a nested list or an element removed by an earlier handler is safe.
export function rowClickHandler(actions: Record<number, (event: Event, row: Node) => void>): Handler {
  const dispatch: Handler = (event) => {
    const local = event === bubblingEvent
    const path = local ? eventPath : event.composedPath()
    // A different copy of the runtime may own the document listener.
    const owner = local ? ownerIndex : path.findIndex((node) => clickHandler(node) === dispatch)
    for (let i = owner; i > 0; ) {
      const node = path[--i] as Element & RowNode
      if (hasOwn.call(node, GEA_DOM_ITEM) && node[GEA_DOM_ITEM] !== undefined) break
      const slot = node.getAttribute?.('data-gea-click')
      if (slot != null) return actions[+slot]?.(event, path[owner] as Node)
    }
  }
  return dispatch
}

let batching = false
let firstFlush: Flush | undefined
let pending: Flush[] | undefined
let endBatch: (() => void) | undefined

function finish(flush: Flush): void {
  try {
    flush(true)
  } catch (error) {
    queueMicrotask(() => {
      throw error
    })
  }
}

function flushBatch(): void {
  const first = firstFlush!
  const rest = pending
  endBatch = firstFlush = pending = undefined
  finish(first)
  if (rest) for (let i = 0; i < rest.length; i++) finish(rest[i])
}

// The first store needs no queue. Keep the end hook separate so apps that
// never schedule a flush can omit the queue and its error handling.
export function scheduleEventFlush(flush: Flush): void {
  if (!batching) queueMicrotask(flush)
  else if (firstFlush) (pending ??= []).push(flush)
  else {
    firstFlush = flush
    endBatch = flushBatch
  }
}

export function ensureClickDelegate(root: Element): void {
  install(root, 'click')
}

export function ensureDelegate(root: Element, type: string): void {
  const route = install(root, type, _NON_BUBBLING.has(type))
  // Older runtimes marked a fully installed delegate with the number 1.
  if (typeof route !== 'object' || route.dispatch) return
  const click = type === 'click'
  const on = '__on_' + type
  const ct = '__onct_' + type
  const fast = '__onf_' + type
  route.dispatch = (node, e) => runNode(node, e, click, on, ct, fast)
}

function install(root: Element, type: string, capture = false): Route {
  const rt: Document = typeof document !== 'undefined' ? document : (root.ownerDocument as Document)
  const flag = _INSTALLED + type
  const routes = rt as unknown as FlagStash
  const prior = routes[flag]
  if (prior) return prior
  const route: Route = {}
  routes[flag] = route
  rt.addEventListener(
    type,
    (e: Event) => {
      if (capture) {
        const node = e.target as Node | null
        if (node && node !== rt) route.dispatch!(node, e)
        return
      }
      // Snapshot the path before running anything, as the DOM does: a handler
      // that detaches its row must not hide the row's ancestors from the walk.
      let path = e.composedPath?.() as Node[] | undefined
      if (!path || path[0] !== e.target) {
        path = []
        for (let n: Node | null = e.target as Node | null; n && n !== rt; n = n.parentNode) path.push(n)
      }
      // Nested events share the outer batch. Keep the original bubble path.
      // A programmatic dispatch can return to application code that makes
      // further writes in this turn. Preserve its microtask boundary.
      const previousEvent = bubblingEvent
      const previousPath = eventPath
      const previousOwner = ownerIndex
      bubblingEvent = e
      eventPath = path
      const start = !batching && e.isTrusted
      if (start) batching = true
      try {
        for (let i = 0; i < path.length && path[i] !== rt; i++) {
          ownerIndex = i
          if (route.dispatch) {
            if (route.dispatch(path[i], e) && e.cancelBubble) return
          } else {
            const handler = clickHandler(path[i])
            if (!handler) continue
            handler(e)
            if (e.cancelBubble) return
          }
        }
      } finally {
        bubblingEvent = previousEvent
        eventPath = previousPath
        ownerIndex = previousOwner
        if (start) {
          batching = false
          endBatch?.()
        }
      }
    },
    capture,
  )
  return route
}
