import type { Expression, IfStatement, Statement } from '@babel/types'

import { t } from '../../utils/babel-interop.ts'

import { attrWrite } from '../utils/attr-write.ts'
import { textWrite } from '../utils/child-text.ts'
import { emitWalkExpr } from '../utils/dom-walk.ts'
import type { WalkKind } from './keyed-list-walks.ts'

type PatchKind = 'text' | 'attr' | 'value'

export type PatchWriteResult =
  | { kind: 'keep' }
  | { kind: 'drop' }
  | {
      kind: 'write'
      field: string
      patchStmt: IfStatement
      initStmt: Statement
      deadBindings: string[]
      /** Runtime helpers the write calls: the caller imports them. */
      helpers: string[]
    }

export interface PatchWriteInput {
  kind: PatchKind
  args: any[]
  getterBody: any
  targetName: string
  walkName: string
  walk: number[]
  walkKinds?: WalkKind[]
  itemName: string
  nonDirectTextWalks: Set<string>
  stashSlots: Map<string, number>
  capturePatchTargets: boolean
  /** A browser build: a boolean shows nothing as text. */
  web: boolean
}

export function buildPatchWrite(input: PatchWriteInput): PatchWriteResult {
  // Text writes already normalize null and undefined to the empty string.
  const body = input.getterBody
  const value =
    input.kind === 'text' &&
    t.isLogicalExpression(body, { operator: '??' }) &&
    t.isStringLiteral(body.right, { value: '' })
      ? body.left
      : body
  const itemPath = extractItemPath(value, input.itemName)
  if (!itemPath || itemPath.length === 0) return { kind: 'keep' }
  // In a browser build a read of several steps stays a binding of its own:
  // it follows every slot on the way, `row.owner` and `owner.name`, and a
  // write to either reaches it. Only a field of the row itself is written
  // from the row's patch, which the list calls when that field was written.
  if (input.web && itemPath.length > 1) return { kind: 'keep' }
  // Non-identifier string keys must retain their exact bracket notation.
  if (itemPath.some((key) => !t.isValidIdentifier(key, false) && !/^(0|[1-9]\d*)$/.test(key))) return { kind: 'keep' }

  if (input.kind === 'attr') {
    const attrName = input.args[3]
    if (!t.isStringLiteral(attrName)) return { kind: 'keep' }
    if ((attrName as any).value === 'key') return { kind: 'drop' }
  }

  const isDirectText = input.kind === 'text' && !input.nonDirectTextWalks.has(input.walkName)
  const canStash = input.walk.length > 0 && (input.capturePatchTargets || input.kind !== 'text' || isDirectText)
  const slotN = canStash ? getStashSlot(input.stashSlots, input.walk) : null
  const elParam = t.identifier('el')
  const itemParam = t.identifier('item')
  const cachedNode = slotN === null ? null : t.memberExpression(elParam, t.identifier('__r' + slotN))
  const nodeWalk = input.walk.length === 0 ? elParam : emitWalkExpr(elParam, input.walk, input.walkKinds)
  // A structural slot can shift the child indices during setup or a later
  // update. Stash the original target instead of walking the changed row.
  const initNodeExpr =
    input.capturePatchTargets && cachedNode
      ? t.assignmentExpression('=', t.cloneNode(cachedNode), t.identifier(input.targetName))
      : nodeWalk
  const itemAccess = buildItemAccess(itemParam, itemPath)
  const patchNodeExpr =
    cachedNode && !input.capturePatchTargets
      ? t.logicalExpression(
          '||',
          cachedNode,
          t.assignmentExpression('=', t.cloneNode(cachedNode), t.cloneNode(nodeWalk)),
        )
      : (cachedNode ?? t.cloneNode(nodeWalk))

  const patchStmt = withDirtyPropGuard(
    buildPatchStatement(input.kind, input.args, patchNodeExpr, itemAccess, itemPath, input.web),
    itemPath,
  )
  const initStmt = buildInitStatement(input.kind, input.args, initNodeExpr, itemPath, input.web)
  // A comment marker must still be replaced with a Text node before the first write.
  const deadBindings =
    input.capturePatchTargets || (input.kind === 'text' && !isDirectText)
      ? []
      : input.kind === 'text'
        ? [input.targetName, input.walkName]
        : [input.targetName]
  return {
    kind: 'write',
    field: itemPath[0],
    patchStmt,
    initStmt,
    deadBindings,
    helpers: input.web && input.kind === 'value' ? ['rowValue'] : [],
  }
}

function getStashSlot(stashSlots: Map<string, number>, walk: number[]): number {
  const key = walk.join(',')
  const existing = stashSlots.get(key)
  if (existing !== undefined) return existing
  const slot = stashSlots.size
  stashSlots.set(key, slot)
  return slot
}

function buildPatchStatement(
  kind: PatchKind,
  args: any[],
  lazyCacheExpr: Expression,
  itemAccess: Expression,
  itemPath: string[],
  web: boolean,
): Statement {
  const n = t.identifier('__n')
  if (kind === 'text') {
    return t.blockStatement([
      t.variableDeclaration('const', [t.variableDeclarator(n, lazyCacheExpr)]),
      ...textWrite(n, itemAccess, web),
    ])
  }
  if (kind === 'value') {
    return t.blockStatement([
      t.variableDeclaration('const', [t.variableDeclarator(n, lazyCacheExpr)]),
      web
        ? t.expressionStatement(t.callExpression(t.identifier('rowValue'), [n, itemAccess]))
        : t.expressionStatement(t.assignmentExpression('=', t.memberExpression(n, t.identifier('value')), itemAccess)),
    ])
  }
  if (web) {
    return t.blockStatement([
      t.variableDeclaration('const', [t.variableDeclarator(n, lazyCacheExpr)]),
      ...attrWrite(n, (args[3] as any).value, buildItemAccess(t.identifier('item'), itemPath)),
    ])
  }
  return t.blockStatement([
    t.variableDeclaration('const', [t.variableDeclarator(n, lazyCacheExpr)]),
    t.expressionStatement(
      t.callExpression(t.memberExpression(n, t.identifier('setAttribute')), [
        args[3] as any,
        t.callExpression(t.identifier('String'), [buildItemAccess(t.identifier('item'), itemPath)]),
      ]),
    ),
  ])
}

function withDirtyPropGuard(stmt: Statement, itemPath: string[]): IfStatement {
  const dirtyProps = t.memberExpression(t.identifier('item'), t.identifier('GEA_DIRTY_PROPS'), true)
  const shouldPatch = t.logicalExpression(
    '||',
    // A cleared set carries no field restriction after a row replacement.
    t.unaryExpression('!', t.optionalMemberExpression(t.cloneNode(dirtyProps), t.identifier('size'), false, true)),
    t.callExpression(t.memberExpression(t.cloneNode(dirtyProps), t.identifier('has')), [t.stringLiteral(itemPath[0])]),
  )
  return t.ifStatement(shouldPatch, t.isBlockStatement(stmt) ? stmt : t.blockStatement([stmt]))
}

function buildInitStatement(
  kind: PatchKind,
  args: any[],
  initNodeExpr: Expression,
  itemPath: string[],
  web: boolean,
): Statement {
  const itemParam = t.identifier('item')
  if (kind === 'text') {
    const n = t.identifier('__n')
    return t.blockStatement([
      t.variableDeclaration('const', [t.variableDeclarator(n, initNodeExpr)]),
      ...textWrite(n, buildItemAccess(itemParam, itemPath), web),
    ])
  }
  if (kind === 'value') {
    return t.blockStatement([
      t.expressionStatement(
        web
          ? t.callExpression(t.identifier('rowValue'), [initNodeExpr, buildItemAccess(itemParam, itemPath)])
          : t.assignmentExpression(
              '=',
              t.memberExpression(initNodeExpr, t.identifier('value')),
              buildItemAccess(itemParam, itemPath),
            ),
      ),
    ])
  }
  if (web) {
    const n = t.identifier('__n')
    return t.blockStatement([
      t.variableDeclaration('const', [t.variableDeclarator(n, initNodeExpr)]),
      ...attrWrite(n, (args[3] as any).value, buildItemAccess(itemParam, itemPath)),
    ])
  }
  return t.blockStatement([
    t.expressionStatement(
      t.callExpression(t.memberExpression(initNodeExpr, t.identifier('setAttribute')), [
        args[3] as any,
        t.callExpression(t.identifier('String'), [buildItemAccess(itemParam, itemPath)]),
      ]),
    ),
  ])
}

function buildItemAccess(base: any, itemPath: string[]): Expression {
  let e: any = base
  for (const p of itemPath) {
    e = /^\d+$/.test(p)
      ? t.memberExpression(e, t.numericLiteral(Number(p)), true)
      : t.memberExpression(e, t.identifier(p))
  }
  return e
}

function extractItemPath(expr: any, itemName: string): string[] | null {
  const parts: string[] = []
  let cur = expr
  while (t.isMemberExpression(cur)) {
    if (cur.computed) {
      if (!t.isStringLiteral(cur.property) && !t.isNumericLiteral(cur.property)) return null
      parts.unshift(String((cur.property as any).value))
    } else {
      if (!t.isIdentifier(cur.property)) return null
      parts.unshift(cur.property.name)
    }
    cur = cur.object
  }
  return t.isIdentifier(cur, { name: itemName }) ? parts : null
}
