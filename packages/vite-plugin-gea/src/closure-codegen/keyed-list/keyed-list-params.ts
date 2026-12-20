import type { Expression } from '@babel/types'

import { t, traverse } from '../../utils/babel-interop.ts'

import type { EmitContext } from '../emit/emit-context.ts'
import { substituteBindings } from '../emit/emit-substitution.ts'
import { extractKeyFromJsxRoot } from './relational-class.ts'

export interface KeyedListBinding {
  name: string
  expr: Expression
}

type RowParam = t.ArrowFunctionExpression['params'][number]

export interface KeyedListParams {
  itemParam: RowParam
  idxParam: RowParam
  destructuredBindings: KeyedListBinding[]
  keyFn: Expression
  explicitKeyExpr: Expression | null
  keyItemName: string | null
  keyIdxName: string
  substitutedKeyExpr: Expression | null
}

export interface SavedBinding {
  name: string
  prev: Expression | undefined
}

// Row factories introduce DOM walk locals and shared handler temporaries.
// Rename conflicting source bindings while the original lexical scopes are
// still intact, before key extraction and observable-item substitution.
const rowLocal = /^(?:root|anchor|e|n|(?:el|evt|marker|anchor|parent|t|h)\d+|__.*)$/

export function prepareRowCallback(callback: t.ArrowFunctionExpression | t.FunctionExpression) {
  const conflicts = callback.params
    .slice(0, 2)
    .flatMap((param) => Object.keys(t.getBindingIdentifiers(param)))
    .filter((name) => rowLocal.test(name))
  if (!conflicts.length) return callback
  const copy = t.cloneNode(callback, true)
  traverse(t.file(t.program([t.expressionStatement(copy)])), {
    Function(path) {
      if (path.node !== copy) return
      for (const name of conflicts) path.scope.rename(name, path.scope.generateUidIdentifier('row').name)
      path.stop()
    },
  })
  return copy
}

export function buildKeyedListParams(
  cb: { params: RowParam[]; body: t.Node },
  names: EmitContext['names'],
): KeyedListParams {
  const rawItemParam = cb?.params?.[0] ?? t.identifier(names.item)
  const idxParam = cb?.params?.[1] ?? t.identifier(names.index)

  let itemParam: RowParam = rawItemParam
  const destructuredBindings: KeyedListBinding[] = []
  if (t.isObjectPattern(rawItemParam)) {
    const itemId = t.identifier(names.item)
    for (const prop of rawItemParam.properties) {
      if (!t.isObjectProperty(prop) || !t.isIdentifier(prop.key)) continue
      const local = t.isIdentifier(prop.value) ? prop.value.name : prop.key.name
      destructuredBindings.push({
        name: local,
        expr: t.memberExpression(itemId, t.identifier(prop.key.name)),
      })
    }
    itemParam = itemId
  }

  const explicitKeyExpr = extractKeyFromJsxRoot(cb?.body)
  const keyItemName = t.isIdentifier(itemParam) ? itemParam.name : null
  const keyIdxName = t.isIdentifier(idxParam) ? idxParam.name : names.index
  let substitutedKeyExpr: Expression | null = null
  let keyFn: Expression

  if (explicitKeyExpr) {
    let keyExpr = explicitKeyExpr
    if (destructuredBindings.length > 0) {
      const m = new Map<string, Expression>()
      for (const b of destructuredBindings) m.set(b.name, b.expr)
      keyExpr = substituteBindings(keyExpr, m)
    }
    substitutedKeyExpr = keyExpr
    keyFn = t.arrowFunctionExpression([itemParam, idxParam], keyExpr)
  } else if (keyItemName) {
    keyFn = t.arrowFunctionExpression(
      [itemParam, idxParam],
      t.logicalExpression(
        '??',
        t.logicalExpression(
          '??',
          t.optionalMemberExpression(t.identifier(keyItemName), t.identifier('id'), false, true),
          t.identifier(keyItemName),
        ),
        t.identifier(keyIdxName),
      ),
    )
  } else {
    keyFn = t.arrowFunctionExpression([itemParam, idxParam], t.identifier(keyIdxName))
  }

  return {
    itemParam,
    idxParam,
    destructuredBindings,
    keyFn,
    explicitKeyExpr,
    keyItemName,
    keyIdxName,
    substitutedKeyExpr,
  }
}

export function installRowBindings(ctx: EmitContext, row: KeyedListParams): SavedBinding[] {
  const saved: SavedBinding[] = []
  // A callback parameter shadows any same-named template alias.
  for (const name of [row.itemParam, row.idxParam].flatMap((param) => Object.keys(t.getBindingIdentifiers(param)))) {
    if (!ctx.bindings.has(name)) continue
    saved.push({ name, prev: ctx.bindings.get(name) })
    ctx.bindings.delete(name)
  }
  for (const b of row.destructuredBindings) {
    saved.push({ name: b.name, prev: ctx.bindings.get(b.name) })
    ctx.bindings.set(b.name, b.expr)
  }
  return saved
}

export function restoreBindings(ctx: EmitContext, saved: SavedBinding[]): void {
  for (const s of saved.reverse()) {
    if (s.prev === undefined) ctx.bindings.delete(s.name)
    else ctx.bindings.set(s.name, s.prev)
  }
}
