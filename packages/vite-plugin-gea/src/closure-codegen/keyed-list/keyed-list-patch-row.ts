import type { BlockStatement, Expression, IfStatement, Statement } from '@babel/types'

import { applyPatchRowPlan } from './keyed-list-patch-apply.ts'
import { collectPatchRowPlan } from './keyed-list-patch-scan.ts'

export { extractSharedHandlersFromBlock, isLowercaseJsxTagRoot } from './keyed-list-shared-handlers.ts'
export {
  createItemBodyReferencesItemInReactiveGetter,
  createItemBodyReferencesRowDisposer,
} from './keyed-list-usage.ts'

export function extractPatchRowFromBlock(
  block: BlockStatement,
  itemName: string,
  capturePatchTargets: boolean,
): { patch: Expression | null; init: Statement[]; writes: Map<IfStatement, string> } {
  const plan = collectPatchRowPlan(block, itemName, capturePatchTargets)
  if (!plan.writes.size) return { patch: null, init: [], writes: plan.writes }
  return { ...applyPatchRowPlan(block, plan, itemName), writes: plan.writes }
}
