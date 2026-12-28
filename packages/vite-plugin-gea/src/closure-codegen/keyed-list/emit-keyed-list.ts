import type { Expression, IfStatement, Statement } from '@babel/types'

import { t } from '../../utils/babel-interop.ts'
import { bindRenderedIndex, useObservableItem } from './keyed-list-item-reader.ts'

import { emitEventInstall } from '../emit/emit-event-install.ts'
import { tidyBlock } from '../emit/emit-core.ts'
import type { EmitContext } from '../emit/emit-context.ts'
import { expressionToPathOrGetter } from '../emit/emit-reactive-source.ts'
import { buildKeyedListConfig, buildSimpleKeyedListConfig } from './keyed-list-config.ts'
import { bindListView, isLowercaseJsxTagRoot, type SharedRowHandler } from './keyed-list-shared-handlers.ts'
import { buildKeyedListCreateItem } from './keyed-list-create-item.ts'
import { buildKeyedListEntryArrows, buildSimpleKeyedListEntryArrows } from './keyed-list-entry-arrows.ts'
import { buildInlinePropKeyedListBlock } from './inline-prop-list.ts'
import { buildRuntimeList } from './runtime-list.ts'
import { buildKeyedListParams, installRowBindings, prepareRowCallback, restoreBindings } from './keyed-list-params.ts'
import {
  createItemBodyReferencesItemInReactiveGetter,
  createItemBodyReferencesRowDisposer,
} from './keyed-list-patch-row.ts'
import { tryExtractPathAndRoot } from '../utils/path-helpers.ts'
import { emitRelationalClassSetup } from './relational-class.ts'
import { delegateRowClicks } from './keyed-list-clicks.ts'
import { prefillRowTemplate } from './keyed-list-template.ts'
import { rowReadsOwner } from './row-owner.ts'
import type { Slot } from '../generator.ts'

export function emitKeyedListSlot(slot: Slot, stmts: Statement[], ctx: EmitContext): void {
  const anchorId = t.identifier('anchor' + slot.index)
  const anchorless = !!slot.payload?.anchorless
  const parentId = t.identifier('parent' + slot.index)
  const sourcePathOrGetter = expressionToPathOrGetter(slot.expr, ctx, {
    allowForeignRoot: true,
  })
  const callback = slot.payload.mapCallback
  // Read from the callback as written, before its names are replaced.
  const readsOwner = rowReadsOwner(callback, ctx)
  const cb =
    t.isArrowFunctionExpression(callback) || t.isFunctionExpression(callback) ? prepareRowCallback(callback) : callback
  const row = buildKeyedListParams(cb, ctx.names)
  const { itemParam, idxParam, keyFn, keyItemName, keyIdxName, substitutedKeyExpr } = row
  const handlers: SharedRowHandler[] = []
  const savedBindings = installRowBindings(ctx, row, slot.expr as Expression)
  const {
    createItem,
    generic,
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
    callback: cb,
    source: slot.expr as Expression,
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

  if (needsItemProxy) useObservableItem(createItem, ctx.importsNeeded)

  const ciName = '__ki_' + listId
  const prName = '__kp_' + listId
  const rqName = '__rq_' + listId
  stmts.push(t.variableDeclaration('const', [t.variableDeclarator(t.identifier(ciName), createItem)]))
  if (patchRowExpr)
    stmts.push(t.variableDeclaration('const', [t.variableDeclarator(t.identifier(prName), patchRowExpr)]))

  const hasOnlyByKeyRelationalClasses = relMatches.every((m) => m.useByKey)
  // The array is a field, and each row one element: what a list that has a
  // function of the runtime made for its kind goes by.
  const plain = sourcePathOrGetter.kind === 'path' && hasOnlyByKeyRelationalClasses && !generic
  // A row taken out of one list of this site can be reused by another list
  // of the site in the same update, with its DOM and its bindings. That is
  // right only between instances of the component, and only for a row that
  // reads nothing from the instance that built it. Such rows belong to the
  // list that shows them. Every other row stays with its builder: a list
  // inside a row, a row that reads the component, a row whose class or
  // update the component drives.
  const movesBetweenInstances =
    !plain && !generic && !ctx.rowParams?.size && !readsOwner && !hasItemSync && relMatches.length === 0
  // Only a list whose rows can go on in another list takes the code that
  // hands rows over. Every other disposes of a row as it takes it out.
  const canUseSimpleKeyedList = !movesBetweenInstances
  const single = plain ? extractSingleProp(sourcePathOrGetter.value) : null
  const renderedIndex = !!(
    !ctx.embedded &&
    cb?.params?.[1] &&
    // An index used as the key cannot move to another position.
    !(t.isIdentifier(idxParam) && t.isIdentifier(substitutedKeyExpr, { name: idxParam.name })) &&
    bindRenderedIndex(createItem, ctx.importsNeeded)
  )
  // Raw entries can be reconciled directly by a single row field. No
  // component proxies, anchor or per-row cleanup may be required.
  const keyField =
    single &&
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
  // The list of a module the compiler wrote out as a list store is told the
  // field that was written by its name. Any other list by one field knows
  // the fields its rows show by a bit each: a row that shows more fields
  // than there are bits is shown by the list of the runtime.
  const ofListStore =
    !!keyField &&
    !!writes &&
    t.isMemberExpression(slot.expr) &&
    t.isIdentifier(slot.expr.object) &&
    ctx.listStoreImports?.get(slot.expr.object.name) === single
  const compactKey = keyField && (ofListStore || hasFieldBits(patchRowExpr, writes)) ? keyField : undefined
  // Each row is a component that follows the object it shows.
  const componentCompact = needsItemProxy && !patchRowExpr && relMatches.length === 0
  // A list of one field whose rows are found by one field of theirs, or
  // whose rows each follow their object, has a function of the runtime made
  // for it: see `runtime-list`. Any other is shown by the list of the
  // runtime. The embedded target has the list of one field written out in
  // place.
  const singleProp = single && (compactKey || componentCompact || ctx.embedded) ? single : null

  const view = t.identifier('__view_' + listId)
  if (compactKey) {
    const init = bindListView(handlers, view, compactKey, slot.expr)
    stmts.push(t.variableDeclaration('const', [t.variableDeclarator(view, init)]))
  }
  // The index of a list shown from a module the compiler wrote out as a list
  // store: the row under each key. A class that follows the key reads it too.
  const byKey = ofListStore ? t.identifier('__byKey_' + listId) : undefined
  if (byKey) {
    specializeField(patchRowExpr, writes!, compactKey!.name)
    // The list hands the index over as it starts, and whenever it takes a new one.
    stmts.push(t.variableDeclaration('let', [t.variableDeclarator(byKey)]))
  }

  const prefilled =
    !!templateInit &&
    !needsItemProxy &&
    !needsRowDisposer &&
    hasOnlyByKeyRelationalClasses &&
    prefillRowTemplate(ctx, stmts, templateInit, t.identifier(prName), !byKey)
  const fieldMask =
    singleProp && !byKey && !needsItemProxy && !needsRowDisposer && !ctx.embedded
      ? specializeMask(patchRowExpr, writes)
      : null
  if (prefilled && !fieldMask && !byKey && writes && t.isArrowFunctionExpression(patchRowExpr)) {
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
        byKey,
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

  if (ctx.web && t.isArrowFunctionExpression(createItem) && t.isBlockStatement(createItem.body))
    tidyBlock(createItem.body)

  if (singleProp && !ctx.embedded) {
    stmts.push(
      buildRuntimeList({
        container: anchorless ? parentId : t.memberExpression(anchorId, t.identifier('parentNode')),
        anchor: anchorless ? null : anchorId,
        listRoot,
        prop: singleProp,
        keyFn,
        create: t.identifier(ciName),
        compact: compactKey ? { key: compactKey, patch: t.identifier(prName), view, byKey } : undefined,
        relMatches,
        fieldMask,
        directMount,
        sharedItem: handlers.some((handler) => handler.item),
        renderedIndex,
        hasItemSync: !!hasItemSync,
        listIndex,
        ctx,
      }),
    )
    return
  }

  if (needsItemProxy) ctx.importsNeeded.add('createItemObservable')
  const entryArrowOptions = {
    names: ctx.names,
    ciName,
    prName,
    rqName,
    needsItemProxy,
    needsRowDisposer,
    ownsRows: movesBetweenInstances,
    rowEntry: generic,
    sharedItem: handlers.some((handler) => handler.item),
    renderedIndex,
    patchRowExpr,
    substitutedKeyExpr,
    keyItemName,
    keyIdxName,
    keyFn,
    importsNeeded: ctx.importsNeeded,
  }

  const { createEntryArrow, patchEntryArrow } = canUseSimpleKeyedList
    ? buildSimpleKeyedListEntryArrows(entryArrowOptions)
    : buildKeyedListEntryArrows(entryArrowOptions)

  if (singleProp) {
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
        relMatches,
        componentCompact,
        directMount,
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
    const reusable = t.variableDeclaration('const', [
      t.variableDeclarator(t.identifier(rqName), t.newExpression(t.identifier('Map'), [])),
    ])
    // One map for the site, or one for each list of it.
    if (movesBetweenInstances) ctx.templateDecls.push(reusable)
    else stmts.push(reusable)
  }

  const buildConfig = canUseSimpleKeyedList ? buildSimpleKeyedListConfig : buildKeyedListConfig
  const cfg = buildConfig({
    names: ctx.names,
    anchorId,
    listRoot,
    pendingName: rqName,
    ownsRows: movesBetweenInstances,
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

// The list of a list store is told which field was written: the patch takes
// its name, and with none it writes every field. A row whose key was written
// is another row to the list, so the key is written with every field only.
function specializeField(patch: Expression | null, writes: Map<IfStatement, string>, key: string): void {
  if (!t.isArrowFunctionExpression(patch)) return
  const field = t.identifier('__field')
  patch.params.push(field)
  for (const [guard, name] of writes) {
    const all = t.unaryExpression('!', t.cloneNode(field))
    guard.test =
      name === key
        ? all
        : t.logicalExpression('||', all, t.binaryExpression('===', t.cloneNode(field), t.stringLiteral(name)))
  }
}

/** The fields the rows show, where each can have a bit: see `specializeMask`. */
function fieldsWithBits(patch: Expression | null, writes: Map<IfStatement, string> | undefined): string[] | null {
  if (!writes || !t.isArrowFunctionExpression(patch) || !t.isBlockStatement(patch.body)) return null
  const keys = [...new Set(writes.values())]
  return keys.length && keys.length <= 30 ? keys : null
}

function hasFieldBits(patch: Expression | null, writes: Map<IfStatement, string> | undefined): boolean {
  return !!fieldsWithBits(patch, writes)
}

// Each field the rows show has a bit, local to this list. The list hands the
// patch the bits of the fields to show again: every bit for all of them. The
// function returned gives the bit of a field by its name, `field`: none for
// a field no row shows.
function specializeMask(patch: Expression | null, writes: Map<IfStatement, string> | undefined): Expression | null {
  const keys = fieldsWithBits(patch, writes)
  if (!keys || !writes || !t.isArrowFunctionExpression(patch) || !t.isBlockStatement(patch.body)) return null
  const mask = t.identifier('__mask')
  patch.params.push(mask)
  for (const [guard, field] of writes) {
    guard.test = t.binaryExpression('&', t.cloneNode(mask), t.numericLiteral(2 ** keys.indexOf(field)))
  }
  return keys.reduce<Expression>(
    (fallback, key, index) =>
      t.conditionalExpression(
        t.binaryExpression('===', t.identifier('field'), t.stringLiteral(key)),
        t.numericLiteral(2 ** index),
        fallback,
      ),
    t.numericLiteral(0),
  )
}
