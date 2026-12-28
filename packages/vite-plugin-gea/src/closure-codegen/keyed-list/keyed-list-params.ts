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
  /** The callback's third parameter, the array itself, when it is a name. */
  arrayParam: string | null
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
  /** The entry counts a row parameter instead of saving an alias. */
  row?: boolean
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

// `{ a, b: c }` reads straight from the row. A default, a rest element, a
// nested or an array pattern stays a pattern: the row factory then reads its
// names through the row's observable, with the pattern's own semantics.
function isPlainProperty(prop: t.ObjectPattern['properties'][number]): boolean {
  return t.isObjectProperty(prop) && !prop.computed && t.isIdentifier(prop.key) && t.isIdentifier(prop.value)
}

export function buildKeyedListParams(
  cb: { params: RowParam[]; body: t.Node },
  names: EmitContext['names'],
): KeyedListParams {
  const rawItemParam = cb?.params?.[0] ?? t.identifier(names.item)
  const idxParam = cb?.params?.[1] ?? t.identifier(names.index)

  let itemParam: RowParam = rawItemParam
  const destructuredBindings: KeyedListBinding[] = []
  if (t.isObjectPattern(rawItemParam) && rawItemParam.properties.every(isPlainProperty)) {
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
    arrayParam: t.isIdentifier(cb?.params?.[2]) ? cb.params[2].name : null,
    destructuredBindings,
    keyFn,
    explicitKeyExpr,
    keyItemName,
    keyIdxName,
    substitutedKeyExpr,
  }
}

/** `source` is the array the list shows: what the callback's third parameter reads. */
export function installRowBindings(ctx: EmitContext, row: KeyedListParams, source?: Expression): SavedBinding[] {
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
  if (row.arrayParam && source) {
    saved.push({ name: row.arrayParam, prev: ctx.bindings.get(row.arrayParam) })
    ctx.bindings.set(row.arrayParam, source)
  }
  const rows = (ctx.rowParams ??= new Map())
  for (const name of rowNames(row)) {
    rows.set(name, (rows.get(name) ?? 0) + 1)
    saved.push({ name, prev: undefined, row: true })
  }
  return saved
}

function rowNames(row: KeyedListParams): string[] {
  return [row.itemParam, row.idxParam].flatMap((param) => Object.keys(t.getBindingIdentifiers(param)))
}

export function restoreBindings(ctx: EmitContext, saved: SavedBinding[]): void {
  for (const s of saved.reverse()) {
    if (s.row) {
      const count = ctx.rowParams!.get(s.name)! - 1
      if (count) ctx.rowParams!.set(s.name, count)
      else ctx.rowParams!.delete(s.name)
    } else if (s.prev === undefined) ctx.bindings.delete(s.name)
    else ctx.bindings.set(s.name, s.prev)
  }
}
