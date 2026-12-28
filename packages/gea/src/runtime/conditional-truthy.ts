import type { Disposer } from './disposer'
import { withTracking, untrack } from './with-tracking'

type BranchFactory = (d: Disposer) => Node

/**
 * Shows what `mkTrue` builds in front of `anchor` while `cond()` is true, and
 * what `mkFalse` builds while it is false: nothing where there is none.
 *
 * `conditionalTruthy` and `conditional` are this function for code that was
 * compiled to give the parent of the anchor first.
 *
 * - Each branch gets a disposer of its own, so what the branch sets up goes
 *   with it.
 * - The anchor of the template stays in place, emptied, for as long as the
 *   conditional lives, and every branch is inserted before it.
 */
export function conditionalAt(
  anchor: Comment,
  disposer: Disposer,
  root: any,
  cond: () => boolean,
  mkTrue: BranchFactory,
  mkFalse?: BranchFactory,
): void {
  let nodes: Node[] | undefined
  let child: Disposer | undefined
  // The branch that is shown. None before the first run, and after one that threw.
  let shown: boolean | undefined

  anchor.nodeValue = ''

  function clear(): void {
    child?.dispose()
    child = undefined
    if (nodes) for (const node of nodes) node.parentNode?.removeChild(node)
    nodes = undefined
  }

  withTracking(disposer, root, () => {
    let node: Node
    let made: Disposer | undefined
    try {
      const next = !!cond()
      if (next === shown) return
      clear()
      shown = next
      const make = next ? mkTrue : mkFalse
      if (!make) return
      const scope = (made = disposer.child())
      // What the branch reads while it is built is not read by the condition:
      // each binding in it follows its own reads.
      node = untrack(() => make(scope))
    } catch (error) {
      // A condition that throws shows neither branch. Of a branch that throws
      // nothing is shown and nothing lives on. The next run builds it again.
      if (made) made.dispose()
      else clear()
      shown = undefined
      throw error
    }
    // A fragment is emptied when it is inserted, so its nodes are noted before.
    // `nodeType` works also where `DocumentFragment` is not a global.
    nodes = node.nodeType === 11 ? Array.from(node.childNodes) : [node]
    anchor.parentNode!.insertBefore(node, anchor)
    child = made
  })

  disposer.add(() => {
    clear()
    anchor.parentNode?.removeChild(anchor)
    shown = undefined
  })
}

/** `conditionalAt`, for code that was compiled to give the parent of the anchor first. */
export function conditionalTruthy(
  _parent: Node,
  anchor: Comment,
  disposer: Disposer,
  root: any,
  cond: () => boolean,
  mkTrue: BranchFactory,
  mkFalse?: BranchFactory,
): void {
  conditionalAt(anchor, disposer, root, cond, mkTrue, mkFalse)
}
