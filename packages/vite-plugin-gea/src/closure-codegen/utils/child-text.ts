import type { Expression, Identifier, Statement } from '@babel/types'

import { t } from '../../utils/babel-interop.ts'

/** `${value ?? ''}`: the text of a value where a boolean prints as a word. */
export function plainText(value: Expression): Expression {
  return t.templateLiteral(
    [t.templateElement({ raw: '', cooked: '' }, false), t.templateElement({ raw: '', cooked: '' }, true)],
    [t.logicalExpression('??', value, t.stringLiteral(''))],
  )
}

/**
 * The text a child value shows: nothing for `null`, `undefined`, `true` and
 * `false`, as the runtime's `textOf` gives it. `value` is named twice.
 */
export function childText(value: Identifier): Expression {
  return t.conditionalExpression(
    // Only a boolean is what `!!` makes of it.
    t.binaryExpression('===', t.cloneNode(value), t.unaryExpression('!', t.unaryExpression('!', t.cloneNode(value)))),
    t.stringLiteral(''),
    plainText(t.cloneNode(value)),
  )
}

/**
 * Statements that write `value` into the text node `node`. A browser build
 * shows nothing for a boolean. A native build keeps the write it had.
 */
export function textWrite(node: Expression, value: Expression, web: boolean, temp = '__v'): Statement[] {
  const target = t.memberExpression(node, t.identifier('nodeValue'))
  if (!web) return [t.expressionStatement(t.assignmentExpression('=', target, plainText(value)))]
  const held = t.identifier(temp)
  return [
    t.variableDeclaration('const', [t.variableDeclarator(held, value)]),
    t.expressionStatement(t.assignmentExpression('=', target, childText(held))),
  ]
}
