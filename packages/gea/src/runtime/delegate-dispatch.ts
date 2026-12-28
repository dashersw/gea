import { links } from './links'
import { PAGE } from './page'

// See `page`: the compiler puts the answer in place of the name, so it is named where it is asked.
declare const __GEA_LIST_STORES__: unknown
// The same for `rowClickHandler`: 0 in a build where no list has rows that share a click handler.
declare const __GEA_ROW_CLICKS__: unknown
declare const __GEA_SLOTS__: unknown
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
 * An event that does not bubble never reaches the document on its way up, so
 * it is heard on its way down, in the capture phase. Which listeners a type
 * gets is decided by its name:
 *
 * - `_NON_BUBBLING`: the browser never sends it bubbling. One listener, on
 *   the way down.
 * - `_bubbling()`: the browser always sends it bubbling. One listener, on the
 *   way up, so a click costs one call at the document and not two. An event
 *   of these types that a page makes itself without `bubbles: true`
 *   (`new Event('click')`) is not heard, as it is not by a listener on any
 *   element above its target.
 * - Every other type (`load`, `toggle`, the media events, a page's own
 *   events) is listened to both ways and each event says which of the two
 *   it is.
 *
 * Although the real DOM listener is on the document, `__onct_*` handlers see
 * element-local semantics: while one runs, `e.currentTarget` is the element
 * that owns it. The other slots hold handlers the compiler proved never read
 * `currentTarget`, so they skip that shadowing.
 */

type Handler = (e: Event) => void

// A Set keeps the membership test native under geatsc; a Record<string, true>
// computed access has no native plan and trips the boxed-equality guard.
export const _NON_BUBBLING = new Set<string>([
  'blur',
  'focus',
  'mouseenter',
  'mouseleave',
  'scroll',
  'pointerenter',
  'pointerleave',
])

let bubbling: Set<string> | undefined

/**
 * The types the browser always sends bubbling, whatever element they are for.
 * Made when it is first asked for, and inside a function: a list this long is
 * written as one string that is split when the package is built, which a
 * bundler keeps in every application if it stands at the top of the module.
 */
export const _bubbling = (): Set<string> =>
  (bubbling ||= new Set<string>([
    'click',
    'dblclick',
    'auxclick',
    'contextmenu',
    'mousedown',
    'mouseup',
    'mousemove',
    'mouseover',
    'mouseout',
    'wheel',
    'keydown',
    'keyup',
    'keypress',
    'input',
    'beforeinput',
    'change',
    'submit',
    'reset',
    'focusin',
    'focusout',
    'pointerdown',
    'pointerup',
    'pointermove',
    'pointerover',
    'pointerout',
    'pointercancel',
    'touchstart',
    'touchmove',
    'touchend',
    'touchcancel',
    'dragstart',
    'drag',
    'dragend',
    'dragenter',
    'dragleave',
    'dragover',
    'drop',
    'copy',
    'cut',
    'paste',
  ]))

// How a type is heard at the document: on its way up, on its way down, or both.
const UP = 0
const DOWN = 1
const BOTH = 2

const documentOf = (root: Element): Document =>
  typeof document !== 'undefined' ? document : (root.ownerDocument as Document)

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
// What list stores asked to have run when the event that is dispatched is over.
let waiting: Flush[] | undefined

function finish(flush: Flush): void {
  try {
    flush(true)
  } catch (error) {
    queueMicrotask(() => {
      throw error
    })
  }
}

// A build without a list store carries none of this: see `install`.
export function scheduleEventFlush(flush: Flush): void {
  if (batching) (waiting ??= []).push(flush)
  else queueMicrotask(flush)
}

export function ensureClickDelegate(root: Element): void {
  install(root, 'click')
}

/** For a type that is known only when the page runs: a handler that came in a spread. */
export function ensureDelegate(root: Element, type: string): void {
  delegateOn(root, type, _NON_BUBBLING.has(type) ? DOWN : _bubbling().has(type) ? UP : BOTH)
}

/**
 * The compiler knows the type of an event it writes a handler for, and how
 * it is heard: nothing for a type that always bubbles, 1 for one that never
 * does, 2 for any other. A build whose handlers are all written out so
 * carries neither list of types, and a page whose handlers are all clicks
 * carries no listener for the way down.
 */
export function delegateOn(root: Element, type: string, how?: number): void {
  const route = install(root, type, how === DOWN)
  // Older runtimes marked a fully installed delegate with the number 1.
  if (typeof route !== 'object' || route.dispatch) return
  const click = type === 'click'
  const on = '__on_' + type
  const ct = '__onct_' + type
  const fast = '__onf_' + type
  const dispatch: Dispatch = (route.dispatch = (node, e) => runNode(node, e, click, on, ct, fast))
  if (!how) return
  // On its way down an event runs the handler of its target and no other.
  const rt = documentOf(root)
  rt.addEventListener(
    type,
    (e: Event) => {
      // Of a type heard both ways, an event that bubbles is heard on its way up.
      if (how === BOTH && e.bubbles !== false) return
      const node = e.target as Node | null
      if (node && node !== rt) dispatch(node, e)
    },
    true,
  )
}

/** The route of a type, with its listener for the way up unless the type is only heard on its way `down`. */
function install(root: Element, type: string, down?: boolean): Route {
  const rt = documentOf(root)
  const flag = _INSTALLED + type
  const routes = rt as unknown as FlagStash
  const prior = routes[flag]
  if (prior) return prior
  const route: Route = {}
  routes[flag] = route
  if (down) return route
  rt.addEventListener(
    type,
    (e: Event) => {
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
      // What `rowClickHandler` goes by: only a build that has one keeps it.
      const rows = typeof __GEA_ROW_CLICKS__ === 'undefined' || !!__GEA_ROW_CLICKS__
      const previousEvent = bubblingEvent
      const previousPath = eventPath
      const previousOwner = ownerIndex
      if (rows) {
        bubblingEvent = e
        eventPath = path
      }
      // Only a list store has anything wait for the end of the event.
      const start =
        !PAGE && (typeof __GEA_LIST_STORES__ === 'undefined' || !!__GEA_LIST_STORES__) && !batching && e.isTrusted
      if (start) batching = true
      try {
        for (let i = 0; i < path.length && path[i] !== rt; i++) {
          if (rows) ownerIndex = i
          if (route.dispatch) {
            if (route.dispatch(path[i], e) && e.cancelBubble) return
          } else {
            // A route that only ever saw clicks reads the one slot a click is kept in.
            const handler = clickHandler(path[i])
            if (!handler) continue
            handler(e)
            if (e.cancelBubble) return
          }
        }
      } finally {
        if (rows) {
          bubblingEvent = previousEvent
          eventPath = previousPath
          ownerIndex = previousOwner
        }
        if (start) {
          batching = false
          const told = waiting
          waiting = undefined
          told?.forEach(finish)
          // What the rest of the runtime was told is run here on some pages: see `slots`.
          const end = (typeof __GEA_SLOTS__ === 'undefined' || !!__GEA_SLOTS__) && links.eventEnd
          if (end) finish(end)
        }
      }
    },
    false,
  )
  return route
}
