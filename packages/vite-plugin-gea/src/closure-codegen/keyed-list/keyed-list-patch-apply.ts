import type { BlockStatement, Expression, Statement } from '@babel/types'

import { t } from '../../utils/babel-interop.ts'

import type { PatchRowPlan } from './keyed-list-patch-scan.ts'
import { cloneAndSubstituteIdents, extractWalkFromExpr, rewriteWalksWithPrefixPiggyback } from './keyed-list-walks.ts'

export function applyPatchRowPlan(
  block: BlockStatement,
  plan: PatchRowPlan,
  itemName: string,
): { patch: Expression; init: Statement[] } {
  const keep2 = pruneExtractedCreateItemStatements(plan.keep, plan.deadBindings)
  const returnIdx = findReturnIndex(keep2)
  const subst: Record<string, string> = { el: 'root' }
  if (itemName !== 'item') subst.item = itemName
  const declWalks = collectDeclWalks(keep2)
  const inlineStmts = plan.initStmts.map((stmt) => {
    const cloned = cloneAndSubstituteIdents(stmt, subst) as Statement
    return rewriteWalksWithPrefixPiggyback(cloned, declWalks) as Statement
  })

  keep2.splice(returnIdx, 0, ...inlineStmts)
  block.body = keep2

  // Patch writes are synthesized solely from DOM walks and item paths.
  // A source index named "item" or "el" is unrelated to these bindings.
  const patch = t.arrowFunctionExpression(
    [t.identifier('el'), t.identifier('item')],
    t.blockStatement([...plan.writes.keys()]),
  )
  return { patch, init: inlineStmts }
}

/**
 * The captures no statement names any more. A capture that an extracted
 * binding no longer needs can still be named by another statement: an event
 * handler on the same element takes the element from it.
 */
function unused(keep: Statement[], candidates: Set<string>): Set<string> {
  const dead = new Set(candidates)
  for (let changed = true; changed; ) {
    changed = false
    const names = (node: t.Node): void => {
      t.traverseFast(node, (inner) => {
        if (t.isIdentifier(inner) && dead.delete(inner.name)) changed = true
      })
    }
    for (const stmt of keep) {
      if (isDeadReplaceWith(stmt, dead)) continue
      if (!t.isVariableDeclaration(stmt)) names(stmt)
      else {
        for (const d of stmt.declarations) {
          if (d.init && !(t.isIdentifier(d.id) && dead.has(d.id.name))) names(d.init)
        }
      }
    }
  }
  return dead
}

function pruneExtractedCreateItemStatements(keep: Statement[], candidates: Set<string>): Statement[] {
  const deadBindings = unused(keep, candidates)
  const keep2: Statement[] = []
  for (const stmt of keep) {
    if (t.isVariableDeclaration(stmt)) {
      const kept = stmt.declarations.filter((d) => !(t.isIdentifier(d.id) && deadBindings.has(d.id.name)))
      if (kept.length === 0) continue
      if (kept.length !== stmt.declarations.length) {
        keep2.push(t.variableDeclaration(stmt.kind, kept))
        continue
      }
    }
    if (isDeadReplaceWith(stmt, deadBindings)) continue
    keep2.push(stmt)
  }
  return keep2
}

function isDeadReplaceWith(stmt: Statement, deadBindings: Set<string>): boolean {
  if (!t.isExpressionStatement(stmt) || !t.isCallExpression(stmt.expression)) return false
  const call = stmt.expression
  return (
    t.isMemberExpression(call.callee) &&
    t.isIdentifier(call.callee.property, { name: 'replaceWith' }) &&
    call.arguments.length === 1 &&
    t.isIdentifier(call.arguments[0]) &&
    deadBindings.has((call.arguments[0] as any).name)
  )
}

function findReturnIndex(stmts: Statement[]): number {
  for (let i = stmts.length - 1; i >= 0; i--) {
    if (t.isReturnStatement(stmts[i])) return i
  }
  return stmts.length
}

function collectDeclWalks(stmts: Statement[]): { name: string; walk: number[] }[] {
  const declWalks: { name: string; walk: number[] }[] = []
  for (const stmt of stmts) {
    if (!t.isVariableDeclaration(stmt)) continue
    for (const d of stmt.declarations) {
      if (!t.isIdentifier(d.id) || !d.init) continue
      const w = extractWalkFromExpr(d.init)
      if (w) declWalks.push({ name: d.id.name, walk: w })
    }
  }
  return declWalks
}
