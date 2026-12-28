import type { Expression } from '@babel/types'

import { t } from '../../utils/babel-interop.ts'
import { eagerTrackSkippedReads } from '../utils/path-helpers.ts'

import type { EmitContext } from './emit-context.ts'
import { containsJsx, lowerJsxInExpression } from './emit-jsx-lowering.ts'

/**
 * `() => expr`, or `(d) => expr` when the expression builds elements: their
 * bindings then belong to the disposer each evaluation is given, and end with
 * the next one.
 */
export function contentGetter(expr: Expression, ctx: EmitContext): Expression {
  if (!containsJsx(expr)) return t.arrowFunctionExpression([], eagerTrackSkippedReads(expr))
  return t.arrowFunctionExpression([t.identifier(ctx.names.disposer)], lowerJsxInExpression(expr, ctx))
}

/** `reactiveContent(text, d, root, get)`: any value, shown where `text` stands. */
export function contentCall(text: Expression, expr: Expression, ctx: EmitContext): Expression {
  ctx.importsNeeded.add('reactiveContent')
  return t.callExpression(t.identifier('reactiveContent'), [
    text,
    t.identifier(ctx.names.disposer),
    ctx.reactiveRoot,
    contentGetter(expr, ctx),
  ])
}

/** A branch factory for a branch that is an expression: `(d) => contentNode(d, root, get)`. */
export function contentBranch(expr: Expression, ctx: EmitContext): Expression {
  ctx.importsNeeded.add('contentNode')
  const disposer = t.identifier(ctx.names.disposer)
  return t.arrowFunctionExpression(
    [disposer],
    t.callExpression(t.identifier('contentNode'), [t.cloneNode(disposer), ctx.reactiveRoot, contentGetter(expr, ctx)]),
  )
}

/** A prop thunk for an expression that builds elements: `trackedValue(d, root, (d) => expr)`. */
export function trackedThunk(expr: Expression, ctx: EmitContext): Expression {
  ctx.importsNeeded.add('trackedValue')
  return t.callExpression(t.identifier('trackedValue'), [
    t.identifier(ctx.names.disposer),
    ctx.reactiveRoot,
    contentGetter(expr, ctx),
  ])
}
