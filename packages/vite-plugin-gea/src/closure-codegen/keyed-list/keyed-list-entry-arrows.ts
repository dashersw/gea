import type { Expression, Identifier, Statement } from '@babel/types'

import type { EmitContext } from '../emit/emit-context.ts'
import { t } from '../../utils/babel-interop.ts'

import { substituteBindings } from '../emit/emit-substitution.ts'

export interface KeyedListEntryArrowOptions {
  names: EmitContext['names']
  ciName: string
  prName: string
  rqName: string
  needsItemProxy: boolean
  needsRowDisposer: boolean
  /** The list disposes its rows. No component owns them. */
  ownsRows?: boolean
  /** The row factory takes the entry, whose element it replaces later. */
  rowEntry?: boolean
  sharedItem?: boolean
  renderedIndex?: boolean
  patchRowExpr: Expression | null
  substitutedKeyExpr: Expression | null
  keyItemName: string | null
  keyIdxName: string
  /** `(item, idx) => key`, with the row callback's own parameters. */
  keyFn?: Expression
  importsNeeded: Set<string>
}

export interface KeyedListEntryArrows {
  createEntryArrow: Expression
  patchEntryArrow: Expression
}

export function buildKeyedListEntryArrows(options: KeyedListEntryArrowOptions): KeyedListEntryArrows {
  const itemId = t.identifier(options.names.item)
  const idxId = t.identifier(options.names.index)
  const newItemId = t.identifier('newItem')
  const newIdxId = t.identifier('newIdx')
  const eId = t.identifier('e')

  options.importsNeeded.add('GEA_PROXY_RAW')
  const createEntryArrow = buildCreateEntryArrow(options, itemId, idxId)
  const patchEntryArrow = buildPatchEntryArrow(options, eId, newItemId, newIdxId)
  return { createEntryArrow, patchEntryArrow }
}

export function buildSimpleKeyedListEntryArrows(options: KeyedListEntryArrowOptions): KeyedListEntryArrows {
  const itemId = t.identifier(options.names.item)
  const idxId = t.identifier(options.names.index)
  const newItemId = t.identifier('newItem')
  const newIdxId = t.identifier('newIdx')
  const eId = t.identifier('e')

  options.importsNeeded.add('GEA_PROXY_RAW')
  const createEntryArrow = buildSimpleCreateEntryArrow(options, itemId, idxId)
  const patchEntryArrow = buildPatchEntryArrow(options, eId, newItemId, newIdxId)
  return { createEntryArrow, patchEntryArrow }
}

function buildCreateEntryArrow(options: KeyedListEntryArrowOptions, itemId: Identifier, idxId: Identifier): Expression {
  const { ciName, rqName, needsItemProxy, needsRowDisposer, importsNeeded } = options
  const createEntryStmts: Statement[] = []
  const kId = t.identifier('__k')
  createEntryStmts.push(
    t.variableDeclaration('const', [t.variableDeclarator(kId, keyExprWith(options, itemId, idxId))]),
  )

  importsNeeded.add('_rescue')
  const rescuedId = t.identifier('__r')
  const rawOnRescueId = t.identifier('__raw')
  const rescueIfStmts: Statement[] = [
    t.variableDeclaration('const', [t.variableDeclarator(rawOnRescueId, buildUnwrap(itemId))]),
  ]
  const rescueBody = buildRescueBody(options, rescuedId, rawOnRescueId, itemId)
  rescueIfStmts.push(
    t.ifStatement(
      t.binaryExpression('!==', t.memberExpression(rescuedId, t.identifier('item')), rawOnRescueId),
      t.blockStatement(rescueBody),
    ),
    t.returnStatement(rescuedId),
  )

  createEntryStmts.push(
    t.variableDeclaration('const', [
      t.variableDeclarator(
        rescuedId,
        t.callExpression(t.identifier('_rescue'), [
          t.identifier(rqName),
          t.callExpression(t.identifier('String'), [t.cloneNode(kId, true)]),
          itemId,
        ]),
      ),
    ]),
    t.ifStatement(rescuedId, t.blockStatement(rescueIfStmts)),
  )

  const rowDId = t.identifier('__rd')
  if (needsRowDisposer) {
    if (options.ownsRows) importsNeeded.add('createDisposer')
    createEntryStmts.push(
      t.variableDeclaration('const', [
        t.variableDeclarator(
          rowDId,
          options.ownsRows
            ? t.callExpression(t.identifier('createDisposer'), [])
            : t.callExpression(t.memberExpression(t.identifier(options.names.disposer), t.identifier('child')), []),
        ),
      ]),
    )
  } else {
    importsNeeded.add('NOOP_DISPOSER')
    createEntryStmts.push(t.variableDeclaration('const', [t.variableDeclarator(rowDId, t.identifier('NOOP_DISPOSER'))]))
  }

  const obsId = t.identifier('__obs')
  const liveItemId = t.identifier('__li')
  if (needsItemProxy) {
    createEntryStmts.push(
      t.variableDeclaration('const', [
        t.variableDeclarator(obsId, t.callExpression(t.identifier('createItemObservable'), [itemId])),
      ]),
      t.variableDeclaration('const', [t.variableDeclarator(liveItemId, obsId)]),
    )
  } else {
    createEntryStmts.push(
      t.variableDeclaration('const', [t.variableDeclarator(obsId, t.nullLiteral())]),
      t.variableDeclaration('const', [t.variableDeclarator(liveItemId, itemId)]),
    )
  }

  // A row that shows its index reads it from an observable, which the list
  // sets again when the row moves.
  const position = t.identifier('__position')
  if (options.renderedIndex) {
    createEntryStmts.push(
      t.variableDeclaration('const', [
        t.variableDeclarator(position, t.callExpression(t.identifier('createItemObservable'), [idxId])),
      ]),
    )
  }

  const elementId = t.identifier('__el')
  const props = [
    t.objectProperty(t.identifier('key'), kId),
    t.objectProperty(t.identifier('item'), buildUnwrap(itemId)),
    t.objectProperty(t.identifier('element'), elementId),
    t.objectProperty(t.identifier('disposer'), rowDId),
    t.objectProperty(t.identifier('obs'), obsId),
  ]
  if (options.renderedIndex) props.push(t.objectProperty(t.identifier('position'), position))
  if (options.rowEntry) {
    const entryId = t.identifier('__e')
    props[2] = t.objectProperty(t.identifier('element'), t.nullLiteral())
    createEntryStmts.push(
      t.variableDeclaration('const', [t.variableDeclarator(entryId, t.objectExpression(props))]),
      t.expressionStatement(
        t.assignmentExpression(
          '=',
          t.memberExpression(entryId, t.identifier('element')),
          t.callExpression(t.identifier(ciName), [
            liveItemId,
            options.renderedIndex ? position : idxId,
            rowDId,
            t.cloneNode(entryId),
          ]),
        ),
      ),
      t.returnStatement(t.cloneNode(entryId)),
    )
    return t.arrowFunctionExpression([itemId, idxId], t.blockStatement(createEntryStmts))
  }
  createEntryStmts.push(
    t.variableDeclaration('const', [
      t.variableDeclarator(
        elementId,
        t.callExpression(t.identifier(ciName), [liveItemId, options.renderedIndex ? position : idxId, rowDId]),
      ),
    ]),
    t.returnStatement(t.objectExpression(props)),
  )

  return t.arrowFunctionExpression([itemId, idxId], t.blockStatement(createEntryStmts))
}

function buildSimpleCreateEntryArrow(
  options: KeyedListEntryArrowOptions,
  itemId: Identifier,
  idxId: Identifier,
): Expression {
  const { ciName, needsItemProxy, needsRowDisposer } = options
  const kId = t.identifier('__k')
  const elementId = t.identifier('__el')
  const rowDId = t.identifier('__rd')
  const obsId = t.identifier('__obs')
  const liveItemId = t.identifier('__li')
  const createEntryStmts: Statement[] = [
    t.variableDeclaration('const', [t.variableDeclarator(kId, keyExprWith(options, itemId, idxId))]),
  ]

  if (needsRowDisposer) {
    createEntryStmts.push(
      t.variableDeclaration('const', [
        t.variableDeclarator(
          rowDId,
          t.callExpression(t.memberExpression(t.identifier(options.names.disposer), t.identifier('child')), []),
        ),
      ]),
    )
  }

  if (needsItemProxy) {
    createEntryStmts.push(
      t.variableDeclaration('const', [
        t.variableDeclarator(obsId, t.callExpression(t.identifier('createItemObservable'), [itemId])),
      ]),
      t.variableDeclaration('const', [t.variableDeclarator(liveItemId, obsId)]),
    )
  }

  const position = t.identifier('__position')
  if (options.renderedIndex) {
    createEntryStmts.push(
      t.variableDeclaration('const', [
        t.variableDeclarator(position, t.callExpression(t.identifier('createItemObservable'), [idxId])),
      ]),
    )
  }
  const createArgs: Expression[] = [needsItemProxy ? liveItemId : itemId, options.renderedIndex ? position : idxId]
  if (needsRowDisposer) createArgs.push(rowDId)

  const props = [
    t.objectProperty(t.identifier('key'), kId),
    t.objectProperty(t.identifier('item'), buildUnwrap(itemId)),
    t.objectProperty(t.identifier('element'), options.rowEntry ? t.nullLiteral() : elementId),
  ]
  if (options.renderedIndex) props.push(t.objectProperty(t.identifier('position'), position))
  if (needsRowDisposer) props.push(t.objectProperty(t.identifier('disposer'), rowDId))
  if (needsItemProxy) props.push(t.objectProperty(t.identifier('obs'), obsId))
  if (options.rowEntry) {
    // The row factory takes the entry, after the row's disposer.
    const entryId = t.identifier('__e')
    if (!needsRowDisposer) createArgs.push(t.identifier('undefined'))
    createEntryStmts.push(
      t.variableDeclaration('const', [t.variableDeclarator(entryId, t.objectExpression(props))]),
      t.expressionStatement(
        t.assignmentExpression(
          '=',
          t.memberExpression(entryId, t.identifier('element')),
          t.callExpression(t.identifier(ciName), [...createArgs, t.cloneNode(entryId)]),
        ),
      ),
      t.returnStatement(t.cloneNode(entryId)),
    )
    return t.arrowFunctionExpression([itemId, idxId], t.blockStatement(createEntryStmts))
  }
  createEntryStmts.push(
    t.variableDeclaration('const', [
      t.variableDeclarator(elementId, t.callExpression(t.identifier(ciName), createArgs)),
    ]),
    t.returnStatement(t.objectExpression(props)),
  )
  return t.arrowFunctionExpression([itemId, idxId], t.blockStatement(createEntryStmts))
}

// A retained element can receive another item with the same key. Shared
// delegated handlers read their item from the element, independently of
// the observable used by expressions in the template.
function refreshSharedItem(entry: Identifier, item: Identifier): Statement {
  const element = t.memberExpression(entry, t.identifier('element'))
  const slot = t.memberExpression(element, t.identifier('GEA_DOM_ITEM'), true)
  return t.expressionStatement(t.assignmentExpression('=', slot, item))
}

function buildRescueBody(
  options: KeyedListEntryArrowOptions,
  rescuedId: Identifier,
  rawOnRescueId: Identifier,
  itemId: Identifier,
): Statement[] {
  const body: Statement[] = [
    t.expressionStatement(
      t.assignmentExpression('=', t.memberExpression(rescuedId, t.identifier('item')), rawOnRescueId),
    ),
  ]

  if (options.sharedItem) body.push(refreshSharedItem(rescuedId, itemId))

  if (options.needsItemProxy) {
    body.push(
      t.expressionStatement(
        t.assignmentExpression(
          '=',
          t.memberExpression(t.memberExpression(rescuedId, t.identifier('obs')), t.identifier('current')),
          itemId,
        ),
      ),
      t.expressionStatement(
        t.callExpression(
          t.memberExpression(t.memberExpression(rescuedId, t.identifier('obs')), t.identifier('_fire')),
          [],
        ),
      ),
    )
  }

  if (options.patchRowExpr) {
    body.push(
      t.expressionStatement(
        t.callExpression(t.identifier(options.prName), [
          t.memberExpression(rescuedId, t.identifier('element')),
          itemId,
        ]),
      ),
    )
  }
  return body
}

function buildPatchEntryArrow(
  options: KeyedListEntryArrowOptions,
  eId: Identifier,
  newItemId: Identifier,
  newIdxId: Identifier,
): Expression {
  const patchEntryStmts: Statement[] = []
  const rawNewId = t.identifier('__raw')
  patchEntryStmts.push(
    t.variableDeclaration('const', [t.variableDeclarator(rawNewId, buildUnwrap(newItemId))]),
    t.expressionStatement(t.assignmentExpression('=', t.memberExpression(eId, t.identifier('item')), rawNewId)),
  )

  if (options.sharedItem) patchEntryStmts.push(refreshSharedItem(eId, newItemId))

  if (options.needsItemProxy) {
    patchEntryStmts.push(
      t.expressionStatement(
        t.assignmentExpression(
          '=',
          t.memberExpression(t.memberExpression(eId, t.identifier('obs')), t.identifier('current')),
          newItemId,
        ),
      ),
      t.expressionStatement(
        t.callExpression(t.memberExpression(t.memberExpression(eId, t.identifier('obs')), t.identifier('_fire')), []),
      ),
    )
  }

  if (options.patchRowExpr) {
    const args: Expression[] = [t.memberExpression(eId, t.identifier('element')), newItemId]
    patchEntryStmts.push(t.expressionStatement(t.callExpression(t.identifier(options.prName), args)))
  }

  return t.arrowFunctionExpression([eId, newItemId, newIdxId], t.blockStatement(patchEntryStmts))
}

function buildUnwrap(expr: Expression): Expression {
  return t.logicalExpression(
    '||',
    t.logicalExpression(
      '&&',
      t.cloneNode(expr, true),
      t.memberExpression(t.cloneNode(expr, true), t.identifier('GEA_PROXY_RAW'), true),
    ),
    t.cloneNode(expr, true),
  )
}

function keyExprWith(options: KeyedListEntryArrowOptions, subject: Expression, idxSubject: Expression): Expression {
  // A destructured row parameter has no single name to substitute. Its key
  // function already binds the pattern, so apply it to the row.
  if (!options.keyItemName && options.keyFn) {
    return t.callExpression(t.cloneNode(options.keyFn, true), [subject, idxSubject])
  }
  const keyExpr: Expression = options.substitutedKeyExpr
    ? t.cloneNode(options.substitutedKeyExpr, true)
    : options.keyItemName
      ? t.logicalExpression(
          '??',
          t.logicalExpression(
            '??',
            t.optionalMemberExpression(t.identifier(options.keyItemName), t.identifier('id'), false, true),
            t.identifier(options.keyItemName),
          ),
          t.identifier(options.keyIdxName),
        )
      : t.identifier(options.keyIdxName)
  const m = new Map<string, Expression>()
  if (options.keyItemName) m.set(options.keyItemName, subject)
  if (options.keyIdxName) m.set(options.keyIdxName, idxSubject)
  return m.size === 0 ? keyExpr : substituteBindings(keyExpr, m)
}
