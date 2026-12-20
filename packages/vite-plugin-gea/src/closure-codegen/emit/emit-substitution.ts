import type { Expression } from '@babel/types'

import { t, traverse, type NodePath } from '../../utils/babel-interop.ts'

/** Resolve template aliases at free read/write sites, preserving lexical scope. */
export function substituteBindings(expr: any, bindings: Map<string, Expression>): any {
  if (!expr) return expr
  if (
    t.isTSAsExpression(expr) ||
    t.isTSTypeAssertion(expr) ||
    t.isTSNonNullExpression(expr) ||
    t.isTSInstantiationExpression(expr)
  ) {
    return substituteBindings(expr.expression, bindings)
  }
  if (bindings.size === 0) return expr

  // A real Babel scope accounts for hoisted variables, block declarations,
  // catch/loop bindings and nested parameter patterns. Assignment patterns
  // write existing references; declaration patterns introduce bindings.
  const node = t.cloneNode(expr, true)
  const container = t.isJSXExpressionContainer(node)
  const target = container ? node.expression : node
  const statement = t.isStatement(target)
  if (!statement && !t.isExpression(target)) return node
  const file = t.file(t.program([statement ? target : t.expressionStatement(target)]))
  traverse(file, {
    Identifier(path) {
      const name = path.node.name
      if (!bindings.has(name) || path.scope.getBinding(name)) return
      if (!path.isReferencedIdentifier() && !isAssignmentTarget(path)) return
      const remaining = new Map(bindings)
      remaining.delete(name)
      const replacement = substituteBindings(bindings.get(name)!, remaining)
      if (
        replacement.extra?.geaPropDefault &&
        t.isConditionalExpression(replacement) &&
        t.isMemberExpression(replacement.alternate) &&
        isAssignmentTarget(path)
      ) {
        const target = t.cloneNode(replacement.alternate, true)
        const parent = path.parentPath
        // Compound writes and ++/-- read first. Seed an undefined value with
        // the default before JS evaluates the update, preserving postfix results.
        if (parent.isUpdateExpression() || (parent.isAssignmentExpression() && parent.node.operator !== '=')) {
          target.object = t.sequenceExpression([
            t.logicalExpression(
              '&&',
              replacement.test,
              t.assignmentExpression('=', t.cloneNode(target, true), replacement.consequent),
            ),
            target.object as Expression,
          ])
        }
        path.replaceWith(target)
      } else {
        path.replaceWith(t.cloneNode(replacement, true))
      }
      path.skip()
    },
  })
  const result = statement ? file.program.body[0] : (file.program.body[0] as any).expression
  return container ? { ...node, expression: result } : result
}

/** Assignment patterns write references; labels and declarations do not. */
export function isAssignmentTarget(path: NodePath): boolean {
  let target = path
  while (target.parentPath) {
    const parent = target.parentPath
    if (
      (parent.isObjectProperty() && target.key === 'value') ||
      parent.isObjectPattern() ||
      parent.isArrayPattern() ||
      parent.isTSAsExpression() ||
      parent.isTSNonNullExpression() ||
      parent.isTSTypeAssertion() ||
      (parent.isRestElement() && target.key === 'argument') ||
      (parent.isAssignmentPattern() && target.key === 'left')
    ) {
      target = parent
      continue
    }
    return (
      ((parent.isAssignmentExpression() || parent.isForInStatement() || parent.isForOfStatement()) &&
        target.key === 'left') ||
      (parent.isUpdateExpression() && target.key === 'argument')
    )
  }
  return false
}
