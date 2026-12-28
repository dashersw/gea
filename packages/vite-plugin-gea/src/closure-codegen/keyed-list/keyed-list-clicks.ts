import { t } from '../../utils/babel-interop.ts'
import { walkJsxToTemplate, type Slot } from '../generator.ts'
import { templateWrapper, type CachedTemplate } from '../emit/template-decl.ts'
import { placeSlots } from '../emit/template-positions.ts'
import type { EmitContext } from '../emit/emit-context.ts'
import type { SharedRowHandler } from './keyed-list-shared-handlers.ts'

export type RowClicks = Set<string>

// Only disjoint descendants with shared handlers can use the row route.
// Ancestor listeners need native bubbling and stop semantics.
export function planRowClicks(
  ctx: EmitContext,
  row: t.JSXElement,
  slots: Slot[],
  template: CachedTemplate,
  handlers: SharedRowHandler[],
): RowClicks | undefined {
  // A named runtime import must not redeclare an application binding.
  if (ctx.names.used.has('rowClickHandler')) return
  const clicks = slots.filter((s) => s.kind === 'event')
  if (!clicks.length || handlers.length !== clicks.length) return
  const captures = new Set<string>()
  for (const slot of clicks) {
    if (!slot.walk.length || !handlers.some((h) => h.slot === slot.index)) return
    if (clicks.some((other) => other !== slot && other.walk.every((child, i) => child === slot.walk[i]))) return
    captures.add('evt' + slot.index)
  }
  // Clone the marker with its element. Re-walking child indices at click
  // time would silently redirect actions after a sibling was inserted.
  const marked = walkJsxToTemplate(row, {
    emitEventDataAttr: true,
    directFnComponents: ctx.directFnComponents,
    bindings: ctx.bindings,
    web: ctx.web,
  })
  // The same markup as the row's template, so the same places.
  if (marked.probe !== undefined) placeSlots(marked, marked.probe, templateWrapper(marked.html), false, row)
  template.parse.arguments[0] = t.stringLiteral(marked.html)
  ctx.importsNeeded.add('rowClickHandler')
  return captures
}

// Bindings are finalized after the list strategy is known. A click pays
// for one walk up to the row, independently of the size of the list.
export function delegateRowClicks(
  scope: t.Statement[],
  block: t.BlockStatement,
  captures: RowClicks,
  handlers: SharedRowHandler[],
  name: t.Identifier,
) {
  // A capture can double as the prefix for another slot's DOM walk.
  // Remove only captures that are unused after template initialization.
  for (const stmt of block.body) {
    const id = t.isVariableDeclaration(stmt) ? stmt.declarations[0].id : null
    t.traverseFast(stmt, (node) => {
      if (node !== id && t.isIdentifier(node)) captures.delete(node.name)
    })
  }
  block.body = block.body.filter((stmt) => {
    if (!t.isVariableDeclaration(stmt) || stmt.declarations.length !== 1) return true
    const id = stmt.declarations[0].id
    return !t.isIdentifier(id) || !captures.has(id.name)
  })

  // The dispatcher already knows which row owns the event, even when
  // a nested listener detached that element earlier in the bubble path.
  for (const handler of handlers) {
    handler.fn.params.push(t.cloneNode(handler.node))
    handler.block.body.splice(0, handler.prefix.length)
  }
  const table = t.objectExpression(handlers.map((h) => t.objectProperty(t.numericLiteral(h.slot), t.cloneNode(h.id))))
  scope.push(
    t.variableDeclaration('const', [
      t.variableDeclarator(name, t.callExpression(t.identifier('rowClickHandler'), [table])),
    ]),
  )
  block.body.splice(
    -1,
    0,
    t.expressionStatement(
      t.assignmentExpression('=', t.memberExpression(t.identifier('root'), t.identifier('__gc')), name),
    ),
  )
}
