import { planRowClicks, type RowClicks } from './keyed-list-clicks.ts'
import { canFillTemplate, type RowTemplate } from './keyed-list-template.ts'
import type { SharedRowHandler } from './keyed-list-shared-handlers.ts'
import type { Expression, IfStatement, Statement } from '@babel/types'

import { t } from '../../utils/babel-interop.ts'

import { collectBindings, type EmitContext } from '../emit/emit-context.ts'
import { compileJsxToBlock, compileJsxToBlockWithSlots } from '../emit/emit-core.ts'
import { substituteBindings } from '../emit/emit-substitution.ts'
import { buildGenericRow, rowIsOneElement } from './generic-row.ts'
import {
  extractPatchRowFromBlock,
  extractSharedHandlersFromBlock,
  isLowercaseJsxTagRoot,
} from './keyed-list-patch-row.ts'
import {
  detectAndStripRelationalClass,
  injectRelationalClassIntoCreateItem,
  type RelationalClassMatch,
} from './relational-class.ts'

export interface KeyedListCreateItemOptions {
  handlers?: SharedRowHandler[]
  /** The callback as written, and the array: for a row that is not one element. */
  callback?: any
  source?: Expression
  cbBody: any
  itemParam: any
  idxParam: any
  ctx: EmitContext
  stmts: Statement[]
  substitutedKeyExpr: Expression | null
}

export interface KeyedListCreateItemResult {
  createItem: Expression
  /** The row factory takes its entry and keeps the entry's element current. */
  generic?: boolean
  writes?: Map<IfStatement, string>
  patchRowExpr: Expression | null
  relMatches: RelationalClassMatch[]
  directMount: boolean
  templateInit?: RowTemplate
  clicks?: RowClicks
  rowEventTypes: Set<string>
  rowFastEventTypes: Set<string>
}

// Custom elements can inspect their siblings as soon as they connect.
// Components and structural slots can also run user code during mount.
function analyzeRowElements(row: t.Node) {
  let native = true
  let plain = true
  let reserved = false
  t.traverseFast(row, (node) => {
    if (!t.isJSXOpeningElement(node)) return
    const name = node.name
    if (!t.isJSXIdentifier(name) || !/^[a-z][a-z0-9]*$/.test(name.name) || name.name === 'script') native = false
    // Keep stateful controls, raw text and foreign subtrees on their normal
    // post-clone initialization path.
    if (
      t.isJSXIdentifier(name) &&
      /^(input|select|option|textarea|template|style|title|svg|math|video|audio|source|iframe|embed|script)$/.test(
        name.name,
      )
    )
      plain = false
    for (const attr of node.attributes) {
      if (t.isJSXAttribute(attr) && t.isJSXIdentifier(attr.name) && attr.name.name.toLowerCase() === 'data-gea-click')
        reserved = true
      if (t.isJSXSpreadAttribute(attr) || (t.isJSXIdentifier(attr.name) && attr.name.name.toLowerCase() === 'is'))
        native = false
    }
  })
  return { native, plain, reserved }
}

export function buildKeyedListCreateItem(options: KeyedListCreateItemOptions): KeyedListCreateItemResult {
  const { cbBody, itemParam, idxParam, ctx, stmts, substitutedKeyExpr } = options
  let createItem: Expression
  let generic = false
  let directMount = false
  let templateInit: RowTemplate | undefined
  let clicks: RowClicks | undefined
  let writes: Map<IfStatement, string> | undefined
  let patchRowExpr: Expression | null = null
  let relMatches: RelationalClassMatch[] = []
  const rowEventTypes = new Set<string>()
  const rowFastEventTypes = new Set<string>()

  if (cbBody && (t.isJSXElement(cbBody) || t.isJSXFragment(cbBody))) {
    relMatches = detectRelationalClasses(cbBody, itemParam, ctx, substitutedKeyExpr)
    const prevInRow = ctx._inKeyedListRow
    const prevRowTypes = ctx._rowEventTypes
    const prevRowFastTypes = ctx._rowFastEventTypes
    ctx._inKeyedListRow = true
    ctx._rowEventTypes = rowEventTypes
    ctx._rowFastEventTypes = rowFastEventTypes
    const { block, slots, template, clickInstalls } = compileJsxToBlockWithSlots(cbBody, ctx)
    ctx._inKeyedListRow = prevInRow
    ctx._rowEventTypes = prevRowTypes
    ctx._rowFastEventTypes = prevRowFastTypes

    let conditions: t.IfStatement[] = []
    if (relMatches.length > 0) {
      markRelationalClassesUsingByKey(relMatches, substitutedKeyExpr, itemParam)
      conditions = injectRelationalClassIntoCreateItem(block, relMatches, itemParam)
    }

    const itemName = t.isIdentifier(itemParam) ? itemParam.name : null
    if (itemName) {
      // These slots can change the row's child indices after the template walk.
      const capturePatchTargets = slots.some(({ kind }) =>
        ['conditional', 'mount', 'direct-fn', 'keyed-list', 'html', 'spread', 'ref'].includes(kind),
      )
      const elements =
        !ctx.embedded && !capturePatchTargets && isLowercaseJsxTagRoot(cbBody) ? analyzeRowElements(cbBody) : null
      directMount = !!elements?.native
      const result = extractPatchRowFromBlock(block, itemName, capturePatchTargets, !ctx.embedded)
      for (const helper of result.helpers) ctx.importsNeeded.add(helper)
      if (template && elements?.native && elements.plain && canFillTemplate(slots, result.init)) {
        templateInit = { ...template, block, item: itemParam, init: result.init, conditions }
      }
      patchRowExpr = result.patch
      writes = result.writes
      if (patchRowExpr) ctx.importsNeeded.add('GEA_DIRTY_PROPS')
      const sharedHandlerMap = extractSharedHandlersFromBlock(block, itemName, idxParam, stmts, ctx, options.handlers)
      if (
        template &&
        t.isJSXElement(cbBody) &&
        elements?.native &&
        elements.plain &&
        !elements.reserved &&
        clickInstalls &&
        !rowEventTypes.size &&
        options.handlers
      ) {
        clicks = planRowClicks(ctx, cbBody, slots, template, options.handlers)
        if (clicks) block.body = block.body.filter((stmt) => !clickInstalls.has(stmt))
      }
      if (!clicks && !ctx.embedded && sharedHandlerMap.size) ctx.importsNeeded.add('eventRow')
    }

    if (itemName && t.isJSXElement(cbBody) && isLowercaseJsxTagRoot(cbBody)) {
      inlineKeyedListRootStamps(block.body, itemName, ctx)
    }

    createItem = t.arrowFunctionExpression([itemParam, idxParam, t.identifier(ctx.names.disposer)], block)
  } else if (ctx.web && options.callback && options.source && !rowIsOneElement(options.callback)) {
    createItem = buildGenericRow(options.callback, itemParam, idxParam, options.source, ctx)
    generic = true
  } else if (cbBody && (t.isConditionalExpression(cbBody) || t.isLogicalExpression(cbBody))) {
    createItem = buildConditionalCreateItem(cbBody, itemParam, idxParam, ctx)
  } else if (cbBody && t.isBlockStatement(cbBody)) {
    createItem = buildBlockCreateItem(cbBody, itemParam, idxParam, ctx)
  } else {
    createItem = t.arrowFunctionExpression(
      [itemParam, idxParam, t.identifier(ctx.names.disposer)],
      cbBody ?? t.nullLiteral(),
    )
  }

  return {
    createItem,
    generic,
    directMount,
    templateInit,
    clicks,
    writes,
    patchRowExpr,
    relMatches,
    rowEventTypes,
    rowFastEventTypes,
  }
}

function detectRelationalClasses(
  cbBody: any,
  itemParam: any,
  ctx: EmitContext,
  keyExpr: Expression | null,
): RelationalClassMatch[] {
  if (!cbBody || !t.isJSXElement(cbBody)) return []
  const itemName = t.isIdentifier(itemParam) ? itemParam.name : null
  // The field of the row that is its key, where the key is one: `row.id`.
  const keyProp =
    itemName &&
    t.isMemberExpression(keyExpr) &&
    !keyExpr.computed &&
    t.isIdentifier(keyExpr.object, { name: itemName }) &&
    t.isIdentifier(keyExpr.property)
      ? keyExpr.property.name
      : null
  return itemName ? detectAndStripRelationalClass(cbBody, itemName, ctx, keyProp) : []
}

function markRelationalClassesUsingByKey(
  relMatches: RelationalClassMatch[],
  substitutedKeyExpr: Expression | null,
  itemParam: any,
): void {
  for (const m of relMatches) {
    if (
      substitutedKeyExpr &&
      t.isMemberExpression(substitutedKeyExpr) &&
      !substitutedKeyExpr.computed &&
      t.isIdentifier(substitutedKeyExpr.property, { name: m.itemKeyProp }) &&
      t.isIdentifier(substitutedKeyExpr.object) &&
      t.isIdentifier(itemParam) &&
      substitutedKeyExpr.object.name === itemParam.name
    ) {
      m.useByKey = true
    }
  }
}

function inlineKeyedListRootStamps(body: Statement[], itemName: string, ctx: EmitContext): void {
  const stampStmts: Statement[] = [
    t.expressionStatement(
      t.assignmentExpression(
        '=',
        t.memberExpression(t.identifier('root'), t.identifier('GEA_DOM_ITEM'), true),
        t.identifier(itemName),
      ),
    ),
  ]
  ctx.importsNeeded.add('GEA_DOM_ITEM')

  let rIdx = body.length
  for (let i = body.length - 1; i >= 0; i--) {
    if (t.isReturnStatement(body[i])) {
      rIdx = i
      break
    }
  }
  body.splice(rIdx, 0, ...stampStmts)
}

function buildConditionalCreateItem(cbBody: any, itemParam: any, idxParam: any, ctx: EmitContext): Expression {
  const bodyStmts: Statement[] = []
  let test: Expression
  let thenBranch: any
  let elseBranch: any
  if (t.isConditionalExpression(cbBody)) {
    test = substituteBindings(cbBody.test, ctx.bindings)
    thenBranch = cbBody.consequent
    elseBranch = cbBody.alternate
  } else {
    test = substituteBindings(cbBody.left, ctx.bindings)
    thenBranch = cbBody.right
    elseBranch = null
  }
  bodyStmts.push(
    t.ifStatement(
      test,
      t.blockStatement(compileBranch(thenBranch, ctx)),
      t.blockStatement(compileBranch(elseBranch, ctx)),
    ),
  )
  return t.arrowFunctionExpression([itemParam, idxParam, t.identifier(ctx.names.disposer)], t.blockStatement(bodyStmts))
}

function compileBranch(branch: any, ctx: EmitContext): Statement[] {
  if (!branch || t.isNullLiteral(branch) || t.isIdentifier(branch, { name: 'undefined' })) {
    return [
      t.returnStatement(
        t.callExpression(t.memberExpression(t.identifier('document'), t.identifier('createComment')), [
          t.stringLiteral(''),
        ]),
      ),
    ]
  }
  if (t.isJSXElement(branch) || t.isJSXFragment(branch)) return compileJsxToBlock(branch, ctx).body
  return [t.returnStatement(branch as Expression)]
}

function buildBlockCreateItem(cbBody: any, itemParam: any, idxParam: any, ctx: EmitContext): Expression {
  const precedingStmts: Statement[] = []
  let inlined = false
  for (const stmt of cbBody.body) {
    if (
      t.isReturnStatement(stmt) &&
      stmt.argument &&
      (t.isJSXElement(stmt.argument) || t.isJSXFragment(stmt.argument))
    ) {
      const saved = new Map(ctx.bindings)
      collectBindings(precedingStmts, ctx.bindings)
      try {
        precedingStmts.push(...compileJsxToBlock(stmt.argument as any, ctx).body)
      } finally {
        ctx.bindings.clear()
        for (const [key, value] of saved) ctx.bindings.set(key, value)
      }
      inlined = true
      break
    }
    precedingStmts.push(stmt)
  }
  return t.arrowFunctionExpression(
    [itemParam, idxParam, t.identifier(ctx.names.disposer)],
    inlined ? t.blockStatement(precedingStmts) : cbBody,
  )
}
