import type { Expression } from '@babel/types'

import { t, traverse } from '../../utils/babel-interop.ts'
import type { EmitContext } from '../emit/emit-context.ts'
import { compileJsxToBlock } from '../emit/emit-core.ts'
import { substituteBindings } from '../emit/emit-substitution.ts'

/**
 * Whether a list callback is one element for every item: `(x) => <li/>`, or
 * a body whose single `return`, its last statement, gives the element. Such
 * a row is compiled to a template. Every other callback is a generic row.
 */
export function rowIsOneElement(callback: any): boolean {
  if (!t.isArrowFunctionExpression(callback) && !t.isFunctionExpression(callback)) return false
  const body = callback.body
  if (t.isJSXElement(body) || t.isJSXFragment(body)) return true
  if (!t.isBlockStatement(body)) return false
  const last = body.body[body.body.length - 1]
  if (!t.isReturnStatement(last) || !(t.isJSXElement(last.argument) || t.isJSXFragment(last.argument))) return false
  let returns = 0
  const count = (node: any): void => {
    if (!node || typeof node !== 'object') return
    if (Array.isArray(node)) return node.forEach(count)
    // A nested function's `return` is its own.
    if (t.isFunction(node) || t.isJSXElement(node) || t.isJSXFragment(node)) return
    if (t.isReturnStatement(node)) returns++
    for (const key of t.VISITOR_KEYS[node.type] ?? []) count(node[key])
  }
  count(body.body)
  return returns === 1
}

/**
 * The row factory for a callback that is not one element: a condition, a
 * body of statements, a text, a function declared elsewhere.
 *
 *     (item, idx, d, entry) => rowContent(entry, d, root, () => <body>, keep)
 *
 * The body is the callback's own, with each element it holds replaced by
 * `rowLeaf(k, (d) => <the element's nodes>)`. The runtime evaluates it under
 * tracking and shows what it gives, so the row follows everything the body
 * reads. `source` is the array, for a callback's third parameter and for a
 * callback that is not written in place.
 */
export function buildGenericRow(
  callback: any,
  itemParam: any,
  idxParam: any,
  source: Expression,
  ctx: EmitContext,
): Expression {
  const disposer = t.identifier(ctx.names.disposer)
  const entry = t.identifier(ctx.names.free('__entry'))
  ctx.importsNeeded.add('rowContent')

  let body: any
  let keep = false
  if (t.isArrowFunctionExpression(callback) || t.isFunctionExpression(callback)) {
    body = withLeaves(callback, ctx)
    // One expression captures nothing: an element it lands on again has
    // read everything through its own bindings and can stay.
    keep = !t.isBlockStatement(body)
  } else {
    const item = t.isIdentifier(itemParam) ? itemParam : t.identifier(ctx.names.item)
    const index = t.isIdentifier(idxParam) ? idxParam : t.identifier(ctx.names.index)
    body = t.callExpression(substituteBindings(callback, ctx.bindings), [
      t.cloneNode(item),
      t.cloneNode(index),
      t.cloneNode(source, true),
    ])
  }

  return t.arrowFunctionExpression(
    [itemParam, idxParam, disposer, entry],
    t.callExpression(t.identifier('rowContent'), [
      t.cloneNode(entry),
      t.cloneNode(disposer),
      ctx.reactiveRoot,
      t.arrowFunctionExpression([], body),
      t.booleanLiteral(keep),
    ]),
  )
}

/** The callback's body with its elements compiled and its aliases resolved. */
function withLeaves(callback: t.ArrowFunctionExpression | t.FunctionExpression, ctx: EmitContext): any {
  const copy = t.cloneNode(callback, true)
  const leaves: Array<{ jsx: any; shadowed: string[] }> = []
  const name = (k: number) => `__gea_leaf_${k}__`
  const take = (path: any): void => {
    // A name the callback declares around this element is not the template's
    // alias of the same name.
    const shadowed = [...ctx.bindings.keys()].filter((alias) => path.scope.getBinding(alias))
    leaves.push({ jsx: path.node, shadowed })
    path.replaceWith(t.identifier(name(leaves.length - 1)))
    path.skip()
  }
  traverse(t.file(t.program([t.expressionStatement(copy)])), { JSXElement: take, JSXFragment: take })

  const compiled = leaves.map(({ jsx, shadowed }, k) => {
    const saved = shadowed.map((alias) => [alias, ctx.bindings.get(alias)!] as const)
    for (const alias of shadowed) ctx.bindings.delete(alias)
    try {
      ctx.importsNeeded.add('rowLeaf')
      return t.callExpression(t.identifier('rowLeaf'), [
        t.numericLiteral(k),
        t.arrowFunctionExpression([t.identifier(ctx.names.disposer)], compileJsxToBlock(jsx, ctx)),
      ])
    } finally {
      for (const [alias, value] of saved) ctx.bindings.set(alias, value)
    }
  })

  const body = substituteBindings(copy.body, ctx.bindings)
  const holder = t.file(t.program([t.isStatement(body) ? body : t.expressionStatement(body)]))
  traverse(holder, {
    Identifier(path) {
      const match = /^__gea_leaf_(\d+)__$/.exec(path.node.name)
      if (!match) return
      path.replaceWith(compiled[+match[1]])
      path.skip()
    },
  })
  const result: any = holder.program.body[0]
  return t.isExpressionStatement(result) ? result.expression : result
}
