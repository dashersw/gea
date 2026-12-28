import type { Expression, Statement } from '@babel/types'

import { t } from '../../utils/babel-interop.ts'
import { EMPTY_FOR_TRUE_ATTRS, keepsFalse } from '../generator/generator-attrs.ts'

/**
 * A browser build's write of `value` to the attribute `name`, the way the
 * runtime's `attrText` decides it: `null`, `undefined` and `false` take the
 * attribute away, except where `false` is a value of the attribute.
 *
 *   const __v = value
 *   if (__v == null || __v === false) target.removeAttribute(name)
 *   else target.setAttribute(name, String(__v))
 */
export function attrWrite(target: Expression, name: string, value: Expression, local = '__v'): Statement[] {
  const v = t.identifier(local)
  const gone = keepsFalse(name)
    ? t.binaryExpression('==', v, t.nullLiteral())
    : t.logicalExpression(
        '||',
        t.binaryExpression('==', v, t.nullLiteral()),
        t.binaryExpression('===', t.cloneNode(v), t.booleanLiteral(false)),
      )
  const text = t.callExpression(t.identifier('String'), [t.cloneNode(v)])
  const shown = EMPTY_FOR_TRUE_ATTRS.has(name.toLowerCase())
    ? t.conditionalExpression(
        t.binaryExpression('===', t.cloneNode(v), t.booleanLiteral(true)),
        t.stringLiteral(''),
        text,
      )
    : text
  return [
    t.variableDeclaration('const', [t.variableDeclarator(t.cloneNode(v), value)]),
    t.ifStatement(
      gone,
      t.expressionStatement(
        t.callExpression(t.memberExpression(t.cloneNode(target), t.identifier('removeAttribute')), [
          t.stringLiteral(name),
        ]),
      ),
      t.expressionStatement(
        t.callExpression(t.memberExpression(t.cloneNode(target), t.identifier('setAttribute')), [
          t.stringLiteral(name),
          shown,
        ]),
      ),
    ),
  ]
}
