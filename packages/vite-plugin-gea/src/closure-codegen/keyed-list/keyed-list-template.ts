import { t } from '../../utils/babel-interop.ts'
import type { EmitContext } from '../emit/emit-context.ts'
import type { CachedTemplate } from '../emit/template-decl.ts'
import type { Slot } from '../generator.ts'

export interface RowTemplate extends CachedTemplate {
  declaration: t.Statement
  block: t.BlockStatement
  item: t.Identifier
  init: t.Statement[]
  conditions: t.IfStatement[]
}

// Every dynamic value on a reusable template must be overwritten. Events
// are installed separately on the clone and the key is metadata.
export function canFillTemplate(slots: Slot[], init: t.Statement[]): boolean {
  if (!init.length) return false
  let fields = 0
  for (const slot of slots) {
    if (slot.kind === 'event') continue
    if (slot.kind === 'attr') {
      const name = slot.payload.attrName
      if (name === 'key') continue
      if (!/^(?:alt|src|title|role|lang|dir|(?:aria|data)-.+)$/.test(name)) return false
    } else if (!slot.directText) return false
    fields++
  }
  return fields === init.length
}

// Reuse the patcher's lazy DOM walks on a single detached model. A deep
// clone copies text and content attributes, but no cached node references.
export function prefillRowTemplate(
  ctx: EmitContext,
  scope: t.Statement[],
  template: RowTemplate,
  patch: t.Identifier,
  /** The patch takes a mask, and is told to write every field. */
  masked: boolean,
): boolean {
  const { cache, parse, target, block, item, init, conditions, declaration } = template
  const index = ctx.templateDecls.indexOf(declaration)
  if (index < 0) return false

  // Keep the last text values private to this list and release them with
  // the view. Take the model out of circulation during user getters, which
  // can render another row synchronously or throw.
  const model = t.identifier(ctx.names.free('__model'))
  const prep: t.Statement[] = [
    t.variableDeclaration('const', [t.variableDeclarator(model, t.logicalExpression('||', cache, parse))]),
    t.expressionStatement(t.assignmentExpression('=', t.cloneNode(cache), t.nullLiteral())),
  ]
  // Keep relational key reads ahead of the text getters, and apply the
  // result to the fresh clone so the template never retains a row class.
  for (const [i, condition] of conditions.entries()) {
    const match = t.identifier(ctx.names.free('__match' + i))
    prep.push(t.variableDeclaration('const', [t.variableDeclarator(match, condition.test)]))
    condition.test = t.cloneNode(match)
  }
  prep.push(
    t.expressionStatement(
      t.callExpression(patch, [t.cloneNode(model), t.cloneNode(item), ...(masked ? [t.numericLiteral(-1)] : [])]),
    ),
  )
  scope.push(...ctx.templateDecls.splice(index, 1))
  target.object = t.assignmentExpression('=', t.cloneNode(cache), t.cloneNode(model))
  block.body = [...prep, ...block.body.filter((stmt) => !init.includes(stmt))]
  return true
}
