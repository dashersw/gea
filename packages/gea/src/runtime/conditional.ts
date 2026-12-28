/**
 * conditional(parent, anchor, disposer, root, cond, mkTrue, mkFalse?)
 *
 * Closure-compiled reactive conditional: mounts one of two branches
 * immediately before `anchor`, and swaps when `cond()` changes. How it does
 * that is written in `conditional-truthy`, which is the same with no second
 * branch.
 *
 * `mkFalse` is optional; if omitted, the falsy branch renders a placeholder
 * comment so the anchor position stays well-defined.
 */

import type { Disposer } from './disposer'
import { conditionalTruthy } from './conditional-truthy'

type BranchFactory = (d: Disposer) => Node

const placeholder: BranchFactory = () => document.createComment('')

export function conditional(
  parent: Node,
  anchor: Comment,
  disposer: Disposer,
  root: object,
  cond: () => boolean,
  mkTrue: BranchFactory,
  mkFalse?: BranchFactory,
): void {
  conditionalTruthy(parent, anchor, disposer, root, cond, mkTrue, mkFalse ?? placeholder)
}
