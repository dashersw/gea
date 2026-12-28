import type { Expression, Statement } from '@babel/types'

import { t } from '../../utils/babel-interop.ts'
import {
  buildKeyedListParams,
  installRowBindings,
  prepareRowCallback,
  restoreBindings,
} from '../keyed-list/keyed-list-params.ts'
import { bindRenderedIndex, useObservableItem } from '../keyed-list/keyed-list-item-reader.ts'
import { rowReadsOwner } from '../keyed-list/row-owner.ts'
import { buildGenericRow } from '../keyed-list/generic-row.ts'

import type { EmitContext } from './emit-context.ts'
import { compileJsxToBlock } from './emit-core.ts'

export function buildMapBranchFn(mapExpr: any, ctx: EmitContext): Expression {
  // A row can move to another instance of the component only when it reads
  // nothing from the instance that built it. See emitKeyedListSlot.
  const arrowExpr = prepareRowCallback(mapExpr.arguments[0])
  const params = arrowExpr.params
  const body = t.isBlockStatement(arrowExpr.body) ? arrowExpr.body : null
  // In a browser build, a callback that is more than one element is a
  // generic row: a condition, a body of statements, a text.
  const generic = !!ctx.web && !(t.isJSXElement(arrowExpr.body) || t.isJSXFragment(arrowExpr.body))
  // A generic row stays with the list that built it.
  const ownRows = generic || !!ctx.rowParams?.size || rowReadsOwner(mapExpr.arguments[0], ctx)
  const returned: any = generic
    ? undefined
    : body
      ? body.body.find((s: any) => t.isReturnStatement(s))?.argument
      : arrowExpr.body
  if (!generic && (!returned || !(t.isJSXElement(returned) || t.isJSXFragment(returned)))) {
    return t.arrowFunctionExpression(
      [t.identifier(ctx.names.disposer)],
      t.callExpression(t.memberExpression(t.identifier('document'), t.identifier('createComment')), [
        t.stringLiteral(''),
      ]),
    )
  }
  // Only rows that can go on in another list take the code that hands rows over.
  const helper = ownRows ? 'keyedListSimple' : 'keyedList'
  ctx.importsNeeded.add(helper)
  const row = buildKeyedListParams({ params, body: returned }, ctx.names)
  const itemParam = row.keyItemName ?? ctx.names.item
  const idxParam = row.keyIdxName
  // Branch lists without an explicit key retain their positional semantics.
  const keyBody = row.substitutedKeyExpr ?? t.identifier(idxParam)
  // A destructured row parameter binds its names in the key function and in
  // the row factory. Everything else names the row `itemParam`.
  const pattern = t.isIdentifier(row.itemParam) ? null : row.itemParam
  const keyFn = t.arrowFunctionExpression(
    [pattern ? t.cloneNode(pattern, true) : t.identifier(itemParam), t.identifier(idxParam)],
    keyBody,
  )
  const keyExpr: Expression = pattern
    ? t.callExpression(t.cloneNode(keyFn, true), [t.identifier(itemParam), t.identifier(idxParam)])
    : keyBody
  // Recursively compile the item JSX as a sub-block (nested template).
  // This path always needs the item-proxy + row disposer: reactive bindings
  // inside createItem register deps via withTracking, and those deps live in
  // row-scoped disposers.
  const saved = installRowBindings(ctx, row, mapExpr.callee.object)
  let createItemFn: Expression
  try {
    const item = pattern ? t.cloneNode(pattern, true) : t.identifier(itemParam)
    createItemFn = generic
      ? buildGenericRow(arrowExpr, item, t.identifier(idxParam), mapExpr.callee.object, ctx)
      : t.arrowFunctionExpression(
          [item, t.identifier(idxParam), t.identifier(ctx.names.disposer)],
          compileJsxToBlock(returned, ctx),
        )
  } finally {
    restoreBindings(ctx, saved)
  }
  ctx.importsNeeded.add('createItemObservable')
  useObservableItem(createItemFn, ctx.importsNeeded)
  // A keyed row can move. A row that shows its index then reads the one it
  // has now. An index used as the key stays with its position.
  const moves =
    !!params[1] &&
    !!row.substitutedKeyExpr &&
    !t.isIdentifier(row.substitutedKeyExpr, { name: idxParam }) &&
    bindRenderedIndex(createItemFn, ctx.importsNeeded)
  if (!ownRows) ctx.importsNeeded.add('_rescue')
  ctx.importsNeeded.add('GEA_PROXY_RAW')
  const listId = 'L' + ctx.listCounter++
  const rqName = '__rq_' + listId
  // One map for the site when its rows can move between instances, or one
  // for each list of it.
  const reusable = t.variableDeclaration('const', [
    t.variableDeclarator(t.identifier(rqName), t.newExpression(t.identifier('Map'), [])),
  ])
  if (!ownRows) {
    ctx.templateDecls.push(reusable)
    ctx.importsNeeded.add('createDisposer')
  }
  const ciName = '__ki_' + listId
  const sourceExpr = mapExpr.callee.object

  // Unwrap expression helper.
  const unwrapExpr = (expr: Expression): Expression =>
    t.logicalExpression(
      '||',
      t.logicalExpression(
        '&&',
        t.logicalExpression(
          '&&',
          t.cloneNode(expr, true),
          t.binaryExpression('===', t.unaryExpression('typeof', t.cloneNode(expr, true)), t.stringLiteral('object')),
        ),
        t.memberExpression(t.cloneNode(expr, true), t.identifier('GEA_PROXY_RAW'), true),
      ),
      t.cloneNode(expr, true),
    )

  // createEntry: rescue → alloc disposer+obs+proxy → call createItem → return entry.
  const createEntryBody: Statement[] = [
    t.variableDeclaration('const', [t.variableDeclarator(t.identifier('__k'), t.cloneNode(keyExpr, true))]),
  ]
  const rescue: Statement[] = [
    t.variableDeclaration('const', [
      t.variableDeclarator(
        t.identifier('__r'),
        t.callExpression(t.identifier('_rescue'), [
          t.identifier(rqName),
          t.callExpression(t.identifier('String'), [t.identifier('__k')]),
          t.identifier(itemParam),
        ]),
      ),
    ]),
    t.ifStatement(
      t.identifier('__r'),
      t.blockStatement([
        // The reused row may stand for another object with the same key.
        t.variableDeclaration('const', [
          t.variableDeclarator(t.identifier('__raw'), unwrapExpr(t.identifier(itemParam))),
        ]),
        t.ifStatement(
          t.binaryExpression(
            '!==',
            t.memberExpression(t.identifier('__r'), t.identifier('item')),
            t.identifier('__raw'),
          ),
          t.blockStatement([
            t.expressionStatement(
              t.assignmentExpression(
                '=',
                t.memberExpression(t.identifier('__r'), t.identifier('item')),
                t.identifier('__raw'),
              ),
            ),
            t.expressionStatement(
              t.assignmentExpression(
                '=',
                t.memberExpression(
                  t.memberExpression(t.identifier('__r'), t.identifier('obs')),
                  t.identifier('current'),
                ),
                t.identifier(itemParam),
              ),
            ),
            t.expressionStatement(
              t.callExpression(
                t.memberExpression(t.memberExpression(t.identifier('__r'), t.identifier('obs')), t.identifier('_fire')),
                [],
              ),
            ),
          ]),
        ),
        t.returnStatement(t.identifier('__r')),
      ]),
    ),
  ]
  if (!ownRows) createEntryBody.push(...rescue)
  createEntryBody.push(
    t.variableDeclaration('const', [
      t.variableDeclarator(
        t.identifier('__rd'),
        // Rows that can move belong to the list that shows them.
        ownRows
          ? t.callExpression(t.memberExpression(t.identifier(ctx.names.disposer), t.identifier('child')), [])
          : t.callExpression(t.identifier('createDisposer'), []),
      ),
    ]),
    t.variableDeclaration('const', [
      t.variableDeclarator(
        t.identifier('__obs'),
        t.callExpression(t.identifier('createItemObservable'), [t.identifier(itemParam)]),
      ),
    ]),
    t.variableDeclaration('const', [t.variableDeclarator(t.identifier('__li'), t.identifier('__obs'))]),
  )
  const entryProps = [
    t.objectProperty(t.identifier('key'), t.identifier('__k')),
    t.objectProperty(t.identifier('item'), unwrapExpr(t.identifier(itemParam))),
    t.objectProperty(t.identifier('element'), generic ? t.nullLiteral() : t.identifier('__el')),
    t.objectProperty(t.identifier('disposer'), t.identifier('__rd')),
    t.objectProperty(t.identifier('obs'), t.identifier('__obs')),
  ]
  if (moves) {
    createEntryBody.push(
      t.variableDeclaration('const', [
        t.variableDeclarator(
          t.identifier('__position'),
          t.callExpression(t.identifier('createItemObservable'), [t.identifier(idxParam)]),
        ),
      ]),
    )
    entryProps.push(t.objectProperty(t.identifier('position'), t.identifier('__position')))
  }
  const rowArgs = [t.identifier('__li'), t.identifier(moves ? '__position' : idxParam), t.identifier('__rd')]
  if (generic) {
    // The row factory takes its entry: it replaces the entry's element later.
    createEntryBody.push(
      t.variableDeclaration('const', [t.variableDeclarator(t.identifier('__e'), t.objectExpression(entryProps))]),
      t.expressionStatement(
        t.assignmentExpression(
          '=',
          t.memberExpression(t.identifier('__e'), t.identifier('element')),
          t.callExpression(t.identifier(ciName), [...rowArgs, t.identifier('__e')]),
        ),
      ),
      t.returnStatement(t.identifier('__e')),
    )
  } else {
    createEntryBody.push(
      t.variableDeclaration('const', [
        t.variableDeclarator(t.identifier('__el'), t.callExpression(t.identifier(ciName), rowArgs)),
      ]),
      t.returnStatement(t.objectExpression(entryProps)),
    )
  }
  const createEntryFn = t.arrowFunctionExpression(
    [t.identifier(itemParam), t.identifier(idxParam)],
    t.blockStatement(createEntryBody),
  )

  // patchEntry: update e.item, fire obs so in-row observers re-run.
  const patchEntryFn = t.arrowFunctionExpression(
    [t.identifier('e'), t.identifier('newItem'), t.identifier('newIdx')],
    t.blockStatement([
      t.expressionStatement(
        t.assignmentExpression(
          '=',
          t.memberExpression(t.identifier('e'), t.identifier('item')),
          unwrapExpr(t.identifier('newItem')),
        ),
      ),
      t.expressionStatement(
        t.assignmentExpression(
          '=',
          t.memberExpression(t.memberExpression(t.identifier('e'), t.identifier('obs')), t.identifier('current')),
          t.identifier('newItem'),
        ),
      ),
      t.expressionStatement(
        t.callExpression(
          t.memberExpression(t.memberExpression(t.identifier('e'), t.identifier('obs')), t.identifier('_fire')),
          [],
        ),
      ),
    ]),
  )

  const config = t.objectExpression([
    t.objectProperty(t.identifier('container'), t.identifier('root')),
    t.objectProperty(t.identifier('anchor'), t.identifier('anchor')),
    t.objectProperty(t.identifier('disposer'), t.identifier(ctx.names.disposer)),
    t.objectProperty(t.identifier('root'), ctx.reactiveRoot),
    ...(ownRows
      ? []
      : [
          t.objectProperty(t.identifier('pending'), t.identifier(rqName)),
          t.objectProperty(t.identifier('ownsRows'), t.booleanLiteral(true)),
        ]),
    t.objectProperty(t.identifier('path'), t.arrowFunctionExpression([], sourceExpr)),
    t.objectProperty(t.identifier('key'), keyFn),
    t.objectProperty(t.identifier('createEntry'), createEntryFn),
    t.objectProperty(t.identifier('patchEntry'), patchEntryFn),
  ])

  const body2 = t.blockStatement([
    t.variableDeclaration('const', [
      t.variableDeclarator(
        t.identifier('root'),
        t.callExpression(t.memberExpression(t.identifier('document'), t.identifier('createElement')), [
          t.stringLiteral('span'),
        ]),
      ),
    ]),
    t.expressionStatement(
      t.callExpression(t.memberExpression(t.identifier('root'), t.identifier('setAttribute')), [
        t.stringLiteral('style'),
        t.stringLiteral('display:contents'),
      ]),
    ),
    t.variableDeclaration('const', [
      t.variableDeclarator(
        t.identifier('anchor'),
        t.callExpression(t.memberExpression(t.identifier('document'), t.identifier('createComment')), [
          t.stringLiteral(''),
        ]),
      ),
    ]),
    t.expressionStatement(
      t.callExpression(t.memberExpression(t.identifier('root'), t.identifier('appendChild')), [t.identifier('anchor')]),
    ),
    t.variableDeclaration('const', [t.variableDeclarator(t.identifier(ciName), createItemFn)]),
    t.expressionStatement(t.callExpression(t.identifier(helper), [config])),
    t.returnStatement(t.identifier('root')),
  ])
  return t.arrowFunctionExpression([t.identifier(ctx.names.disposer)], body2)
}
