import type { Expression, IfStatement, Statement } from '@babel/types'

import { t } from '../../utils/babel-interop.ts'
import { bindRenderedIndex, useObservableItem } from './keyed-list-item-reader.ts'

import { emitEventInstall } from '../emit/emit-event-install.ts'
import type { EmitContext } from '../emit/emit-context.ts'
import { expressionToPathOrGetter } from '../emit/emit-reactive-source.ts'
import { buildKeyedListConfig, buildSimpleKeyedListConfig } from './keyed-list-config.ts'
import { bindListView, isLowercaseJsxTagRoot, type SharedRowHandler } from './keyed-list-shared-handlers.ts'
import { buildKeyedListCreateItem } from './keyed-list-create-item.ts'
import { buildKeyedListEntryArrows, buildSimpleKeyedListEntryArrows } from './keyed-list-entry-arrows.ts'
import { buildInlinePropKeyedListBlock } from './inline-prop-list.ts'
import { buildKeyedListParams, installRowBindings, prepareRowCallback, restoreBindings } from './keyed-list-params.ts'
import {
  createItemBodyReferencesItemInReactiveGetter,
  createItemBodyReferencesRowDisposer,
} from './keyed-list-patch-row.ts'
import { tryExtractPathAndRoot } from '../utils/path-helpers.ts'
import { emitRelationalClassSetup } from './relational-class.ts'
import { delegateRowClicks } from './keyed-list-clicks.ts'
import { prefillRowTemplate } from './keyed-list-template.ts'
import type { Slot } from '../generator.ts'

export function emitKeyedListSlot(slot: Slot, stmts: Statement[], ctx: EmitContext): void {
  const anchorId = t.identifier('anchor' + slot.index)
  const anchorless = !!slot.payload?.anchorless
  const parentId = t.identifier('parent' + slot.index)
  const sourcePathOrGetter = expressionToPathOrGetter(slot.expr, ctx, {
    allowForeignRoot: true,
  })
  const callback = slot.payload.mapCallback
  const cb =
    t.isArrowFunctionExpression(callback) || t.isFunctionExpression(callback) ? prepareRowCallback(callback) : callback
  const row = buildKeyedListParams(cb, ctx.names)
  const { itemParam, idxParam, keyFn, keyItemName, keyIdxName, substitutedKeyExpr } = row
  const handlers: SharedRowHandler[] = []
  const savedBindings = installRowBindings(ctx, row)
  const {
    createItem,
    writes,
    patchRowExpr,
    relMatches,
    rowEventTypes,
    rowFastEventTypes,
    directMount,
    templateInit,
    clicks,
  } = buildKeyedListCreateItem({
    handlers,
    cbBody: cb?.body,
    itemParam,
    idxParam,
    ctx,
    stmts,
    substitutedKeyExpr,
  })
  restoreBindings(ctx, savedBindings)

  const listRoot = resolveListRoot(slot.expr, sourcePathOrGetter, ctx)
  const listIndex = ctx.listCounter++
  const listId = 'L' + listIndex
  const hasItemSync = ctx.hasItemSync?.()

  const needsItemProxy = !(
    patchRowExpr &&
    t.isIdentifier(itemParam) &&
    !createItemBodyReferencesItemInReactiveGetter(createItem, itemParam.name)
  )
  const needsRowDisposer = !(
    patchRowExpr &&
    t.isIdentifier(itemParam) &&
    !createItemBodyReferencesRowDisposer(createItem)
  )

  if (needsItemProxy) {
    ctx.importsNeeded.add('createItemObservable')
    useObservableItem(createItem, ctx.importsNeeded)
  }

  const ciName = '__ki_' + listId
  const prName = '__kp_' + listId
  const rqName = '__rq_' + listId
  stmts.push(t.variableDeclaration('const', [t.variableDeclarator(t.identifier(ciName), createItem)]))
  if (patchRowExpr)
    stmts.push(t.variableDeclaration('const', [t.variableDeclarator(t.identifier(prName), patchRowExpr)]))

  const hasOnlyByKeyRelationalClasses = relMatches.every((m) => m.useByKey)
  const canUseSimpleKeyedList = sourcePathOrGetter.kind === 'path' && hasOnlyByKeyRelationalClasses
  const singleProp = canUseSimpleKeyedList ? extractSingleProp(sourcePathOrGetter.value) : null
  const renderedIndex = !!(
    singleProp &&
    !ctx.embedded &&
    cb?.params?.[1] &&
    // An index used as the key cannot move to another position.
    !(t.isIdentifier(idxParam) && t.isIdentifier(substitutedKeyExpr, { name: idxParam.name })) &&
    bindRenderedIndex(createItem, ctx.importsNeeded)
  )
  // Raw entries can be reconciled directly by a single row field. No
  // component proxies, anchor or per-row cleanup may be required.
  const compactKey =
    singleProp &&
    anchorless &&
    !renderedIndex &&
    isLowercaseJsxTagRoot(cb?.body) &&
    !ctx.embedded &&
    !needsItemProxy &&
    !needsRowDisposer &&
    patchRowExpr &&
    t.isMemberExpression(slot.expr) &&
    !slot.expr.computed &&
    t.isIdentifier(slot.expr.object) &&
    t.isIdentifier(itemParam) &&
    t.isMemberExpression(substitutedKeyExpr) &&
    !substitutedKeyExpr.computed &&
    t.isIdentifier(substitutedKeyExpr.object, { name: itemParam.name }) &&
    t.isIdentifier(substitutedKeyExpr.property)
      ? substitutedKeyExpr.property
      : undefined

  const view = t.identifier('__view_' + listId)
  if (compactKey) {
    const init = bindListView(handlers, view, compactKey, slot.expr)
    stmts.push(t.variableDeclaration('const', [t.variableDeclarator(view, init)]))
  }

  const prefilled =
    !!templateInit &&
    !needsItemProxy &&
    !needsRowDisposer &&
    hasOnlyByKeyRelationalClasses &&
    prefillRowTemplate(ctx, stmts, templateInit, t.identifier(prName))
  const fieldMask =
    singleProp && !needsItemProxy && !needsRowDisposer && !ctx.embedded
      ? specializeDirtyMask(patchRowExpr, writes, !!compactKey || prefilled)
      : null
  if (prefilled && !fieldMask && writes && t.isArrowFunctionExpression(patchRowExpr)) {
    // Lists sourced from getters or wider records use a Set of changed
    // fields. Give their initializer the same full-write option as masks.
    const all = t.identifier(ctx.names.free('__full'))
    patchRowExpr.params.push(all)
    for (const guard of writes.keys()) guard.test = t.logicalExpression('||', t.cloneNode(all), guard.test)
  }

  if (clicks && t.isArrowFunctionExpression(createItem) && t.isBlockStatement(createItem.body)) {
    delegateRowClicks(stmts, createItem.body, clicks, handlers, t.identifier(ctx.names.free('__click_' + listId)))
  }

  if (relMatches.length > 0) {
    for (const m of relMatches)
      emitRelationalClassSetup(m, stmts, ctx, {
        inlineDirectProp: !!compactKey,
      })
  }

  if (anchorless && !singleProp) {
    stmts.push(
      t.variableDeclaration('const', [
        t.variableDeclarator(
          anchorId,
          t.callExpression(t.memberExpression(t.identifier('document'), t.identifier('createComment')), [
            t.stringLiteral(''),
          ]),
        ),
      ]),
      t.expressionStatement(t.callExpression(t.memberExpression(parentId, t.identifier('appendChild')), [anchorId])),
    )
  }

  const eventContainer = anchorless ? parentId : t.memberExpression(anchorId, t.identifier('parentNode'))
  for (const type of rowEventTypes) emitEventInstall(eventContainer, type, false, stmts, ctx)
  for (const type of rowFastEventTypes) emitEventInstall(eventContainer, type, true, stmts, ctx)

  const entryArrowOptions = {
    names: ctx.names,
    ciName,
    prName,
    rqName,
    needsItemProxy,
    needsRowDisposer,
    sharedItem: handlers.some((handler) => handler.item),
    renderedIndex,
    patchRowExpr,
    substitutedKeyExpr,
    keyItemName,
    keyIdxName,
    importsNeeded: ctx.importsNeeded,
  }

  const { createEntryArrow, patchEntryArrow } = canUseSimpleKeyedList
    ? buildSimpleKeyedListEntryArrows(entryArrowOptions)
    : buildKeyedListEntryArrows(entryArrowOptions)

  if (singleProp) {
    const componentCompact = needsItemProxy && !patchRowExpr && relMatches.length === 0
    stmts.push(
      buildInlinePropKeyedListBlock({
        anchorId,
        containerId: anchorless ? parentId : undefined,
        anchorless,
        listRoot,
        prop: singleProp,
        keyFn,
        createEntryArrow,
        patchEntryArrow,
        compact: compactKey
          ? {
              key: compactKey,
              patch: t.identifier(prName),
              create: t.identifier(ciName),
              view,
            }
          : undefined,
        relMatches,
        fieldMask,
        componentCompact,
        directMount,
        renderedIndex,
        onSync: hasItemSync
          ? t.callExpression(t.memberExpression(t.thisExpression(), t.identifier('onItemSync')), [
              t.stringLiteral(listId),
              t.numericLiteral(listIndex),
            ])
          : undefined,
        ctx,
      }),
    )
    return
  }

  const helper = canUseSimpleKeyedList ? 'keyedListSimple' : 'keyedList'
  ctx.importsNeeded.add(helper)
  if (!canUseSimpleKeyedList) {
    ctx.templateDecls.push(
      t.variableDeclaration('const', [
        t.variableDeclarator(t.identifier(rqName), t.newExpression(t.identifier('Map'), [])),
      ]),
    )
  }

  const buildConfig = canUseSimpleKeyedList ? buildSimpleKeyedListConfig : buildKeyedListConfig
  const cfg = buildConfig({
    names: ctx.names,
    anchorId,
    listRoot,
    pendingName: rqName,
    path: sourcePathOrGetter.value,
    keyFn,
    createEntryArrow,
    patchEntryArrow,
    relMatches,
    itemParam,
  })
  const args = [cfg]
  if (hasItemSync) {
    ctx.importsNeeded.add('withListSync')
    const syncArgs: Expression[] = [t.thisExpression(), t.numericLiteral(listIndex)]
    if (sourcePathOrGetter.kind === 'getter') syncArgs.push(t.identifier(ctx.names.disposer))
    args.push(t.callExpression(t.identifier('withListSync'), syncArgs))
  }
  stmts.push(t.expressionStatement(t.callExpression(t.identifier(helper), args)))
}

function extractSingleProp(path: Expression): string | null {
  if (!t.isArrayExpression(path) || path.elements.length !== 1) return null
  const element = path.elements[0]
  return t.isStringLiteral(element) ? element.value : null
}

function resolveListRoot(sourceExpr: Expression, sourcePathOrGetter: any, ctx: EmitContext): Expression {
  if (sourcePathOrGetter.kind !== 'path') return ctx.reactiveRoot
  if (sourcePathOrGetter.root) return sourcePathOrGetter.root
  const info = tryExtractPathAndRoot(sourceExpr)
  return info && !t.isThisExpression(info.root) ? info.root : ctx.reactiveRoot
}

// Keep bits local to this list. Bit zero is the store's boolean dirty marker,
// bit one represents a write outside the template. An unmasked replacement
// must refresh every field, including rows delivered by older stores.
function specializeDirtyMask(
  patch: Expression | null,
  writes: Map<IfStatement, string> | undefined,
  explicitMask: boolean,
): Expression | null {
  if (!writes || !t.isArrowFunctionExpression(patch) || !t.isBlockStatement(patch.body)) return null
  const keys = [...new Set(writes.values())]
  if (!keys.length || keys.length > 30) return null
  const mask = t.identifier('__mask')
  const dirty = t.memberExpression(t.identifier('item'), t.identifier('GEA_DIRTY'), true)
  const bits = t.binaryExpression('>>>', dirty, t.numericLiteral(1))
  // A direct batch can supply a known field. Template initialization must
  // force a full write even when a new row has pending dirty bits.
  let value: Expression = t.logicalExpression('||', bits, t.numericLiteral(-1))
  if (explicitMask) {
    const fieldMask = t.identifier('__fieldMask')
    patch.params.push(fieldMask)
    value = t.logicalExpression('??', fieldMask, value)
  }
  patch.body.body.unshift(t.variableDeclaration('const', [t.variableDeclarator(mask, value)]))
  for (const [guard, field] of writes) {
    guard.test = t.binaryExpression('&', mask, t.numericLiteral(2 ** (keys.indexOf(field) + 1)))
  }
  return keys.reduce<Expression>(
    (fallback, key, index) =>
      t.conditionalExpression(
        t.binaryExpression('===', t.identifier('field'), t.stringLiteral(key)),
        t.numericLiteral(2 ** (index + 2)),
        fallback,
      ),
    t.numericLiteral(2),
  )
}
