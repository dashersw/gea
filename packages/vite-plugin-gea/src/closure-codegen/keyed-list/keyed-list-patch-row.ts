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
  web: boolean,
): { patch: Expression | null; init: Statement[]; writes: Map<IfStatement, string>; helpers: Set<string> } {
  const plan = collectPatchRowPlan(block, itemName, capturePatchTargets, web)
  if (!plan.writes.size) return { patch: null, init: [], writes: plan.writes, helpers: plan.helpers }
  return { ...applyPatchRowPlan(block, plan, itemName), writes: plan.writes, helpers: plan.helpers }
}
