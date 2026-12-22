import type { Expression, Identifier } from '@babel/types'

import { t } from '../../utils/babel-interop.ts'

/**
 * `typeof v === 'boolean' ? '' : `${v ?? ''}`` — the text a direct
 * `nodeValue` write must produce, matching the runtime's `patch(node, 'text')`.
 */
export function textValueExpression(value: Identifier): Expression {
  return t.conditionalExpression(
    t.binaryExpression('===', t.unaryExpression('typeof', t.cloneNode(value)), t.stringLiteral('boolean')),
    t.stringLiteral(''),
    t.templateLiteral(
      [t.templateElement({ raw: '', cooked: '' }), t.templateElement({ raw: '', cooked: '' }, true)],
      [t.logicalExpression('??', t.cloneNode(value), t.stringLiteral(''))],
    ),
  )
}
