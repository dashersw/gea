import type { BlockStatement, Expression, IfStatement } from '@babel/types'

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
): { patch: Expression | null; writes: Map<IfStatement, string> } {
  const plan = collectPatchRowPlan(block, itemName, capturePatchTargets)
  return { patch: plan.writes.size ? applyPatchRowPlan(block, plan, itemName) : null, writes: plan.writes }
}
