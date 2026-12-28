import { defaultTreeAdapter, html, parseFragment, serialize, type DefaultTreeAdapterTypes } from 'parse5'

import type { t } from '../../utils/babel-interop.ts'
import { compilerError } from '../../utils/compile-error.ts'
import { PROBE_ATTRIBUTE, type TemplateSpec } from '../generator/generator-types.ts'

type Node = DefaultTreeAdapterTypes.ChildNode
type Element = DefaultTreeAdapterTypes.Element

/**
 * Take the place of every slot from the template as an HTML parser builds it.
 *
 * The walker counts JSX children. A parser does not always build what was
 * written: it puts a `<tbody>` around the rows of a table, ends a `<p>` before
 * a block element, moves stray content out of a table. Here the template is
 * parsed the way a browser parses it, with every element numbered, and each
 * slot gets the path its node really has.
 *
 * A template the parser builds as written is left as it is. Any other is
 * replaced by the markup of what the parser built, so that every parser that
 * reads the template, a browser's or a simpler one on a server, builds the
 * same tree. A slot whose node the parser does not keep fails the build,
 * where the mistake can be seen and fixed.
 *
 * `probe` is the template with every element numbered, in the wrapper the
 * template has, if it has one. Sets the paths in `spec` and its `html`.
 */
export function placeSlots(
  spec: TemplateSpec,
  probe: string,
  wrapper: 'svg' | 'math' | undefined,
  wrapped: boolean,
  source: t.Node,
): void {
  const parents = spec.parents
  if (!parents || (!spec.slots.length && !parents.length)) return
  // A template of SVG or MathML elements is parsed inside an `<svg>` or a
  // `<math>` at run time too.
  const context = wrapper
    ? defaultTreeAdapter.createElement(wrapper, wrapper === 'svg' ? html.NS.SVG : html.NS.MATHML, [])
    : null
  const parse = (markup: string) => parseFragment(context, markup, {})
  let fragment = parse(probe)
  let tree = read(fragment.childNodes[0], wrapped)

  let moved = !asWritten(tree, parents)
  const places = spec.slots.map((slot) => {
    const at = place(slot, tree, source)
    const container = slot.payload?.anchorless ?? slot.payload?.appendOnly
    if (!same(at, slot.walk) || (container && !same(at, container.parentWalk))) moved = true
    return at
  })
  if (!moved) return

  // What the parser built, written out, must be what it builds from that.
  const built = serialize(fragment)
  fragment = parse(built)
  tree = read(fragment.childNodes[0], wrapped)
  if (serialize(fragment) !== built) throw unplaced(source, source)
  spec.slots.forEach((slot, i) => {
    const at = place(slot, tree, source)
    if (!same(at, places[i])) throw unplaced(slot.expr, source)
    const container = slot.payload?.anchorless ?? slot.payload?.appendOnly
    if (!same(at, slot.walk)) {
      slot.walk = at
      slot.walkKinds = undefined
    }
    if (container && !same(at, container.parentWalk)) {
      container.parentWalk = at
      container.parentWalkKinds = undefined
    }
  })
  for (const element of tree.elements.values()) {
    element.attrs = element.attrs.filter((attr) => attr.name !== PROBE_ATTRIBUTE)
  }
  spec.html = serialize(fragment)
}

interface Tree {
  root: Node | undefined
  /** Elements by their number in the probe. */
  elements: Map<number, Element>
  /** Marker comments by the index of their slot. */
  comments: Map<number, Node>
  /** Each numbered element's parent number, and whether the parser added an element. */
  parents: Map<number, number>
  added: boolean
}

function read(root: Node | undefined, wrapped: boolean): Tree {
  const tree: Tree = { root, elements: new Map(), comments: new Map(), parents: new Map(), added: false }
  const visit = (node: Node, parent: number, wrapper: boolean): void => {
    if (defaultTreeAdapter.isCommentNode(node)) {
      if (/^\d+$/.test(node.data)) tree.comments.set(+node.data, node)
      return
    }
    if (!defaultTreeAdapter.isElementNode(node)) return
    const mark = node.attrs.find((attr) => attr.name === PROBE_ATTRIBUTE)
    let number = parent
    if (mark) {
      number = +mark.value
      tree.elements.set(number, node)
      tree.parents.set(number, parent)
    } else if (!wrapper) tree.added = true
    for (const child of node.childNodes) visit(child, number, false)
  }
  if (root) visit(root, -1, wrapped)
  return tree
}

/** Whether every element is where it was written, and no other was added. */
function asWritten(tree: Tree, parents: number[]): boolean {
  if (tree.added || tree.parents.size !== parents.length) return false
  let last = -1
  // A map lists its entries in the order the elements were met.
  for (const [number, parent] of tree.parents) {
    if (number !== last + 1 || parents[number] !== parent) return false
    last = number
  }
  return true
}

function place(slot: TemplateSpec['slots'][number], tree: Tree, source: t.Node): number[] {
  const container = slot.payload?.anchorless ?? slot.payload?.appendOnly
  const element: number | undefined = container ? container.element : slot.element
  const node = element === undefined ? tree.comments.get(slot.index) : tree.elements.get(element)
  if (!node) throw unplaced(slot.expr, source)
  const steps: number[] = []
  for (let at: Node = node; at !== tree.root; ) {
    const parent = at.parentNode
    if (!parent || !defaultTreeAdapter.isElementNode(parent)) throw unplaced(slot.expr, source)
    steps.unshift(parent.childNodes.indexOf(at))
    at = parent
  }
  if (slot.directText) {
    if (!defaultTreeAdapter.isTextNode((node as Element).childNodes[0])) throw unplaced(slot.expr, source)
    steps.push(0)
  }
  return steps
}

function unplaced(node: t.Node | null | undefined, source: t.Node): Error {
  return compilerError(
    'An HTML parser does not keep this part of the template where it is written, so it cannot be rendered.',
    node?.loc ? node : source,
    'Check how the elements around it are nested. A browser moves or drops, for example, a block element inside <p>, content directly inside <table>, and an element inside <template>.',
  )
}

function same(a: number[], b: number[]): boolean {
  return a.length === b.length && a.every((step, i) => step === b[i])
}
