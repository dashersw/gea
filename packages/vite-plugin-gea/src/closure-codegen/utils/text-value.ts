import type { Expression, Identifier } from '@babel/types'

import { t } from '../../utils/babel-interop.ts'

/**
 * `typeof v === 'boolean' ? '' : `${v ?? ''}`` — the text a direct
 * `nodeValue` write must produce, matching the runtime's `patch(node, 'text')`.
 * `useString` emits `String(v ?? '')` instead, which also accepts symbols.
 */
export function textValueExpression(value: Identifier, useString = false): Expression {
  const text = t.logicalExpression('??', t.cloneNode(value), t.stringLiteral(''))
  return t.conditionalExpression(
    t.binaryExpression('===', t.unaryExpression('typeof', t.cloneNode(value)), t.stringLiteral('boolean')),
    t.stringLiteral(''),
    useString
      ? t.callExpression(t.identifier('String'), [text])
      : t.templateLiteral(
          [t.templateElement({ raw: '', cooked: '' }), t.templateElement({ raw: '', cooked: '' }, true)],
          [text],
        ),
  )
}
