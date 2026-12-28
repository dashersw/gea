import type { Disposer } from './disposer'
import { bind } from './bind'
import { patchText } from './patch'

// The template holds a placeholder character at a text position. A first
// value of `undefined` must still replace it, so it cannot be the initial
// "previous" value.
const UNSET = {}

export function reactiveTextValue(
  node: Text | Element,
  d: Disposer,
  root: object,
  pathOrGetter: readonly string[] | (() => unknown),
): void {
  let prev: unknown = UNSET
  bind(d, root, pathOrGetter, (v) => {
    prev = patchText(node, prev, v)
  })
}

function removeAll(nodes: Node[] | null): void {
  if (nodes) for (const n of nodes) n.parentNode?.removeChild(n)
}

/** `next` stands where `live` stood. */
function swap(live: Node, next: Node): Node {
  live.parentNode?.replaceChild(next, live)
  return next
}

export function reactiveText(
  node: Text | Element,
  d: Disposer,
  root: object,
  pathOrGetter: readonly string[] | (() => unknown),
): void {
  let prev: unknown = UNSET
  let live: Node = node
  // For array children (`.map(...)` returning DOM nodes), remember the live
  // set so we can replace on subsequent renders.
  let liveChildren: Node[] | null = null
  bind(d, root, pathOrGetter, (v) => {
    // Array of Nodes (e.g. from `.map(item => <Node/>)`) → wrap in a fragment.
    if (Array.isArray(v)) {
      const frag = document.createDocumentFragment()
      const nodes: Node[] = []
      for (const item of v) {
        if (item == null || item === true || item === false) continue
        const n = typeof (item as Node).nodeType === 'number' ? (item as Node) : document.createTextNode(String(item))
        frag.appendChild(n)
        nodes.push(n)
      }
      // Tear down previous array.
      removeAll(liveChildren)
      // The nodes stand in for the text position, which shows nothing
      // meanwhile: neither the placeholder nor an earlier scalar or node.
      if (live.nodeType === 3) live.nodeValue = ''
      else if (live.nodeType !== 8 && live !== node) live = swap(live, document.createTextNode(''))
      prev = ''
      live.parentNode?.insertBefore(frag, live)
      liveChildren = nodes
      return
    }
    // Scalar value arriving after an array — clear the array first.
    removeAll(liveChildren)
    liveChildren = null
    if (v && typeof (v as Node).nodeType === 'number') {
      if (v === live) return
      live = swap(live, v as Node)
      prev = v
      return
    }
    if (live.nodeType !== 3 && live.nodeType !== 8 && live !== node) {
      live = swap(live, document.createTextNode(''))
      prev = undefined
    }
    prev = patchText(live, prev, v)
  })
}
