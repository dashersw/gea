/**
 * The general way to show what a JSX expression gives, for every expression
 * the compiler has no narrower form for.
 *
 * `reactiveContent` shows a value of any kind at one place among its siblings.
 * `rowContent` does the same for one row of a list, which stands as one node.
 * `trackedValue` keeps a value that holds DOM nodes, for a prop.
 *
 * All three evaluate the expression under tracking, so a write to anything it
 * read evaluates it again, whichever way the read was reached: a method, a
 * helper function, a branch taken only later.
 *
 * `null`, `undefined`, `true` and `false` show nothing, as in a text binding:
 * `cond && <b/>` shows nothing while `cond` is false.
 *
 * Browser builds only. Nothing here is compiled for a native target.
 */
import { bind } from './bind'
import type { Disposer } from './disposer'
import { GEA_KEEPS_NODES } from './internal-symbols'
import { keptOf } from './kept'
import { tell } from './slots'
import { isObject } from './store-helpers'
import { trackRead, untrack, withTracking } from './with-tracking'

/** The nodes and texts a value shows as, in order. */
function parts(value: unknown, into: Array<Node | string>): void {
  if (value == null || value === '' || value === true || value === false) return
  if (Array.isArray(value)) for (const part of value) parts(part, into)
  // A fragment is emptied when it is inserted. Its children are what stands in the page.
  else if ((value as Node).nodeType === 11) for (const child of (value as Node).childNodes) into.push(child)
  else into.push(typeof (value as Node).nodeType === 'number' ? (value as Node) : String(value))
}

// What stands where nothing but a text does, or nothing at all.
const NONE: Array<Node | string> = []

/**
 * Show what `get` gives where `anchor` stands. A single text is written into
 * `anchor`. Nodes stand before it, and it is empty.
 *
 * `get` takes a disposer when its expression builds elements. Their bindings
 * live until the expression is evaluated again.
 *
 * With `owned`, the content is taken out of the document when `d` is disposed:
 * for content that stands at the root of a branch, where no element of the
 * branch holds it.
 */
export function reactiveContent(
  anchor: Text,
  d: Disposer,
  root: object,
  get: (scope: Disposer) => unknown,
  owned?: boolean,
): void {
  let shown = NONE
  // The text the anchor was given last. It is not read back from the page:
  // nothing else writes to the anchor, and a text is the common case.
  let written: string | undefined
  // An expression that builds elements gets a disposer of its own, emptied
  // before each evaluation.
  const scope = get.length ? d.child() : d
  const show = (value?: unknown): void => {
    let next = NONE
    let text = ''
    // What is no object is a text or nothing, the common case: no list is made for it.
    if (isObject(value)) {
      parts(value, (next = []))
      // One text alone is the anchor's own text.
      if (next.length === 1 && typeof next[0] === 'string') text = next.pop() as string
    } else if (value != null && typeof value !== 'boolean') text = String(value)
    if (written !== text) anchor.nodeValue = written = text
    // The nodes are the same none as before, for a text: the page is not asked for anything.
    const parent = shown !== next && anchor.parentNode
    if (parent) {
      if (shown.length) {
        const kept = new Set(next)
        for (const old of shown as Node[]) if (!kept.has(old) && old.parentNode === parent) parent.removeChild(old)
      }
      let before: Node = anchor
      for (let i = next.length; i--; ) {
        let node = next[i]
        if (typeof node === 'string') next[i] = node = document.createTextNode(node)
        if (node.parentNode !== parent || node.nextSibling !== before) parent.insertBefore(node, before)
        before = node
      }
    }
    shown = next
  }
  withTracking(d, root, () => {
    let value: unknown
    try {
      if (scope !== d) scope.dispose()
      value = get(scope)
    } catch (error) {
      // What threw shows nothing, and says so.
      show()
      throw error
    }
    show(value)
  })
  if (owned) d.add(show)
}

/** The content of a branch that is an expression, as a node to insert. */
export function contentNode(d: Disposer, root: object, get: (scope: Disposer) => unknown): Node {
  const fragment = document.createDocumentFragment()
  const anchor = fragment.appendChild(document.createTextNode(''))
  reactiveContent(anchor, d, root, get, true)
  return fragment
}

/** One of the elements a row callback can give, by its number in the callback. */
class Leaf {
  k: number
  make: (d: Disposer) => Node
  constructor(k: number, make: (d: Disposer) => Node) {
    this.k = k
    this.make = make
  }
}

export function rowLeaf(k: number, make: (d: Disposer) => Node): Leaf {
  return new Leaf(k, make)
}

/** The one node a row stands as, for any value its callback gives. */
function rowNode(value: unknown): Node {
  // Nothing to show still takes a place, so the row keeps its position.
  if (value == null || value === false || value === true || value === '') return document.createComment('')
  const node = value as Node
  if (typeof node.nodeType === 'number' && node.nodeType !== 11) return node
  if (!Array.isArray(value) && typeof node.nodeType !== 'number') return document.createTextNode(String(value))
  // Several nodes: an element that takes no box of its own holds them.
  const next: Array<Node | string> = []
  parts(value, next)
  const holder = document.createElement('span')
  holder.setAttribute('style', 'display:contents')
  // A string is appended as a text.
  for (const part of next) holder.append(part)
  return holder
}

/**
 * The node of a list row whose callback is more than one element: a
 * condition, statements, a function declared elsewhere, a text.
 *
 * `get` is the callback's body with each element replaced by a `rowLeaf`.
 * When what it read changes, it runs again and the row's node is replaced,
 * in the document and in `entry`. With `keep`, a row that lands on the same
 * element as before stays as it is: the body is one expression, so the
 * element reads everything through its own bindings.
 */
export function rowContent(
  entry: { element: Node | null },
  d: Disposer,
  root: object,
  get: () => unknown,
  keep: boolean,
): Node {
  let node: Node | undefined
  let shown = -1
  const scope = d.child()
  const show = (value: unknown): void => {
    const leaf = value instanceof Leaf ? value : null
    if (node && keep && leaf && leaf.k === shown) return
    scope.dispose()
    shown = leaf ? leaf.k : -1
    const next = leaf ? untrack(() => leaf.make(scope)) : rowNode(value)
    if (node) {
      const parent = node.parentNode
      if (parent) parent.replaceChild(next, node)
      entry.element = next
    }
    node = next
  }
  // A row whose callback throws shows nothing: see `bind`.
  bind(d, root, get, show)
  return node!
}

/** The value of an expression that holds an element: nothing where it gave a boolean. */
function withoutBooleans<T>(value: T): T {
  if (value === true || value === false) return undefined as T
  if (Array.isArray(value) && value.some((item) => item === true || item === false)) {
    return value.map((item) => (item === true || item === false ? undefined : item)) as T
  }
  return value
}

/** What `trackedValue` holds. Its readers subscribe to `current` as to a store field. */
class Held<T> {
  current!: T
}

/**
 * A prop thunk for a value that holds DOM nodes, such as
 * `header={store.on && <b>hi</b>}`. The nodes are built once and every read
 * gives the same ones, until something the expression read changes. Then the
 * value is built again and whoever read it is told.
 */
export function trackedValue<T>(d: Disposer, root: object, get: (scope: Disposer) => T): () => T {
  let held: Held<T> | undefined
  const read = () => {
    if (!held) {
      const own = (held = new Held<T>())
      const scope = get.length ? d.child() : d
      withTracking(d, root, () => {
        if (scope !== d) scope.dispose()
        own.current = withoutBooleans(get(scope))
        // Nothing has read it when it is first built. A first run that threw
        // while the page was updated can have been read, and built nothing.
        const k = keptOf(own)
        if (k) tell(k, 'current', { obj: own, key: 'current', value: own.current })
      })
    }
    trackRead(held, 'current')
    return held.current
  }
  // The children of a component are otherwise built once and kept.
  ;(read as { [GEA_KEEPS_NODES]?: boolean })[GEA_KEEPS_NODES] = true
  return read
}
