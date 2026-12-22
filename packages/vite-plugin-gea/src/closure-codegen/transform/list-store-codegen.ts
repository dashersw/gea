import { parse } from '@babel/parser'
import type { Expression } from '@babel/types'
import { t, traverse, type NodePath } from '../../utils/babel-interop.ts'

export function isScalarType(type: t.TSType): boolean {
  return (
    t.isTSStringKeyword(type) ||
    t.isTSNumberKeyword(type) ||
    t.isTSBooleanKeyword(type) ||
    t.isTSNullKeyword(type) ||
    t.isTSUndefinedKeyword(type) ||
    (t.isTSUnionType(type) && type.types.every(isScalarType))
  )
}

function isOwnList(node: t.Node | null | undefined, list: string): node is t.MemberExpression {
  return (
    t.isMemberExpression(node) &&
    !node.computed &&
    t.isThisExpression(node.object) &&
    t.isIdentifier(node.property, { name: list })
  )
}

const batchSource = parse(`
  const __BATCH__ = [__FIELD__];
  try {
    for (;;) {
      const __ROW__ = __raw(__ARRAY__[__INDEX__]);
      const __OLD__ = __ROW__.__KEY__;
      let __NEXT__ = __VALUE__;
      if (__OLD__ !== __NEXT__) {
        __ROW__.__KEY__ = __NEXT__;
        __BATCH__.push(__ROW__, __OLD__, __NEXT__);
      }
    }
  } finally {
    if (__BATCH__.length > 1) __commitRows(__ARRAY__, __BATCH__);
  }
`).program.body

const scalarAssignments = new Set(['=', '+=', '-=', '*=', '/=', '%=', '|=', '&=', '^=', '<<=', '>>=', '>>>=', '**='])

// An array for-of and a counted loop can use the same update kernel.
// Only accept loops whose control expressions cannot invoke application code.
type RowLoop = NodePath<t.ForStatement> | NodePath<t.ForOfStatement>

function matchLoop(path: RowLoop, receiver: t.MemberExpression['object']) {
  if (t.isForOfStatement(path.node)) {
    const { left, right, await: asynchronous } = path.node
    if (asynchronous || !t.isVariableDeclaration(left) || (left.kind !== 'const' && left.kind !== 'let')) return
    const id = left.declarations[0]?.id
    if (!t.isIdentifier(id) || !t.isIdentifier(receiver, { name: id.name })) return
    return { source: right, access: right }
  }

  const { init, test, update } = path.node
  if (!t.isVariableDeclaration(init) || init.declarations.length !== 1) return
  const { id: index, init: start } = init.declarations[0]
  if (!t.isIdentifier(index) || !t.isNumericLiteral(start) || !Number.isSafeInteger(start.value) || start.value < 0)
    return
  const counter = { name: index.name }
  if (
    !t.isBinaryExpression(test, { operator: '<' }) ||
    !t.isIdentifier(test.left, counter) ||
    !t.isMemberExpression(test.right) ||
    test.right.computed ||
    !t.isIdentifier(test.right.property, { name: 'length' })
  )
    return
  if (
    !(t.isUpdateExpression(update, { operator: '++' }) && t.isIdentifier(update.argument, counter)) &&
    !(
      t.isAssignmentExpression(update, { operator: '+=' }) &&
      t.isIdentifier(update.left, counter) &&
      t.isNumericLiteral(update.right) &&
      Number.isSafeInteger(update.right.value) &&
      update.right.value > 0
    )
  )
    return
  if (
    !t.isMemberExpression(receiver) ||
    !receiver.computed ||
    !t.isIdentifier(receiver.property, counter) ||
    !t.isNodesEquivalent(test.right.object, receiver.object)
  )
    return
  const step = t.isUpdateExpression(update) ? t.numericLiteral(1) : update.right
  return { index, init, update, start, step, source: test.right.object, access: receiver.object }
}

// Do not lift application code out of a loop or compare an unwrapped
// object to a proxy. Restrict these operands to literals and parameters
// that are known to hold primitive values throughout the operation.
export function isStableScalar(scope: NodePath['scope'], expression: Expression) {
  if (
    t.isStringLiteral(expression) ||
    t.isNumericLiteral(expression) ||
    t.isBooleanLiteral(expression) ||
    t.isNullLiteral(expression)
  )
    return true
  if (!t.isIdentifier(expression)) return false
  const binding = scope.getBinding(expression.name)
  const type = binding?.identifier.typeAnnotation
  return (
    binding?.constant &&
    binding.kind === 'param' &&
    t.isTSTypeAnnotation(type) &&
    (t.isTSNumberKeyword(type.typeAnnotation) ||
      t.isTSStringKeyword(type.typeAnnotation) ||
      t.isTSBooleanKeyword(type.typeAnnotation))
  )
}

// Keep the original array identity even if a local alias outlives a store
// replacement. The finally block delivers prior writes if a later row throws.
function planRowWrites(path: RowLoop, list: string) {
  if (!path.parentPath.isBlockStatement()) return
  const { body } = path.node
  const stmt = t.isBlockStatement(body) ? (body.body.length === 1 ? body.body[0] : null) : body
  if (!t.isExpressionStatement(stmt)) return
  const write = stmt.expression
  if (!t.isAssignmentExpression(write) && !t.isUpdateExpression(write)) return
  const left = t.isAssignmentExpression(write) ? write.left : write.argument
  if (!t.isMemberExpression(left) || left.computed || !t.isIdentifier(left.property)) return
  const matched = matchLoop(path, left.object)
  if (!matched) return
  const { source, access } = matched
  const old = path.scope.generateUidIdentifier('previous')
  let value: Expression = old
  if (t.isAssignmentExpression(write)) {
    const { right, operator } = write
    if (!scalarAssignments.has(operator)) return
    if (
      operator === '=' &&
      t.isUnaryExpression(right, { operator: '!' }) &&
      t.isNodesEquivalent(left, right.argument)
    ) {
      value = t.unaryExpression('!', old)
    } else {
      if (!(matched.index && t.isIdentifier(right, { name: matched.index.name })) && !isStableScalar(path.scope, right))
        return
      value =
        operator === '='
          ? right
          : t.binaryExpression(operator.slice(0, -1) as t.BinaryExpression['operator'], old, right)
    }
  }
  let alias: NodePath<t.VariableDeclarator> | undefined
  let canShare = !matched.index || matched.init.kind === 'let'
  if (t.isIdentifier(source)) {
    const binding = path.scope.getBinding(source.name)
    if (
      !binding?.constant ||
      binding.kind !== 'const' ||
      !binding.path.isVariableDeclarator() ||
      !isOwnList(binding.path.node.init, list) ||
      binding.referencePaths.some((ref) => ref.node !== source && ref.node !== access)
    )
      return
    alias = binding.path
    // A cached array can outlive a store replacement. Only re-read it
    // from a shared helper when the declaration immediately precedes us.
    const decl = alias.parentPath
    canShare &&=
      decl.isVariableDeclaration() &&
      decl.node.declarations.length === 1 &&
      decl.parentPath === path.parentPath &&
      decl.getNextSibling().node === path.node
    if (!matched.index && !canShare) return
  } else if (!isOwnList(source, list)) return
  const usesIndex =
    matched.index && t.isAssignmentExpression(write) && t.isIdentifier(write.right, { name: matched.index.name })
  const replace = !usesIndex && t.isAssignmentExpression(write, { operator: '=' }) && value === write.right
  return { path, matched, alias, canShare, old, value, write, key: left.property, usesIndex, replace }
}

type WritePlan = NonNullable<ReturnType<typeof planRowWrites>>

// Generate the iterator check only when a for-of operation needs it.
// A custom iterator may skip rows, throw after a yield, or mutate the
// receiver. Use the public array for that case, with ordinary writes.
function rowEditor(indexed: boolean, iterable: boolean, replaces: boolean) {
  const change = replaces ? 'replace ? edit : ' : ''
  const guard = iterable
    ? `
    if (${indexed ? 'start == null &&' : ''} (Object.getPrototypeOf(rows) !== Array.prototype ||
        Object.getOwnPropertyDescriptor(rows, Symbol.iterator))) {
      for (const row of __store.__LIST_KEY__) row[field] = ${change}edit(row[field]);
      return;
    }`
    : ''
  const loop = indexed ? 'let i = start || 0; i < rows.length; i += step || 1' : 'const entry of rows'
  return parse(`
    const __editRows = (field, edit${indexed ? ', start, step' : ''}${replaces ? ', replace' : ''}) => {
      const rows = __data;
      ${guard}
      const edits = [field];
      try {
        for (${loop}) {
          const row = __raw(${indexed ? 'rows[i]' : 'entry'});
          const old = row[field];
          const next = ${change}edit(old${indexed ? ', i' : ''});
          if (old !== next) {
            row[field] = next;
            edits.push(row, old, next);
          }
        }
      } finally {
        if (edits.length > 1) __commitRows(rows, edits);
      }
    };
  `).program.body[0]
}

function sharedRowWrites(
  { path, matched, alias, old, value, write, key, usesIndex, replace }: WritePlan,
  indexed: boolean,
) {
  const { index, start, step } = matched
  if (t.isUpdateExpression(write)) value = t.updateExpression(write.operator, old, true)
  const edit = replace ? value : t.arrowFunctionExpression(usesIndex ? [old, index] : [old], value)
  const args: Expression[] = [t.stringLiteral(key.name), edit]
  if (indexed && (replace || index)) {
    args.push(start || t.nullLiteral())
    if (replace || !t.isNumericLiteral(step, { value: 1 })) args.push(step || t.nullLiteral())
  }
  if (replace) args.push(t.booleanLiteral(true))
  alias?.parentPath.remove()
  path.replaceWith(t.expressionStatement(t.callExpression(t.identifier('__editRows'), args)))
}

function indexedRowWrites({ path, matched, alias, old, value, write, key }: WritePlan) {
  const { index, init, update } = matched
  const next = path.scope.generateUidIdentifier('next')
  let array = t.identifier('__data')
  if (alias && t.isIdentifier(matched.source)) {
    alias.node.init = array
    array = matched.source
  }
  const batch = batchSource.map((stmt) => t.cloneNode(stmt))
  const loop = (batch[1] as t.TryStatement).block.body[0] as t.ForStatement
  replaceLeanPlaceholders(batch, {
    __BATCH__: path.scope.generateUidIdentifier('edits'),
    __FIELD__: t.stringLiteral(key.name),
    __KEY__: key,
    __ROW__: path.scope.generateUidIdentifier('row'),
    __NEXT__: next,
    __INDEX__: index,
    __OLD__: old,
    __VALUE__: value,
    __ARRAY__: array,
  })
  if (t.isUpdateExpression(write)) {
    const statements = (loop.body as t.BlockStatement).body
    statements.splice(statements.length - 1, 0, t.expressionStatement(t.updateExpression(write.operator, next)))
  }
  loop.init = init
  loop.test = t.binaryExpression('<', t.cloneNode(index), t.memberExpression(array, t.identifier('length')))
  loop.update = update
  path.replaceWithMultiple(batch)
  path.skip()
}

// A raw length write would skip the array set trap and lose a removal.
function isLengthRead(path: NodePath<t.MemberExpression>): boolean {
  return (
    !path.node.computed &&
    t.isIdentifier(path.node.property, { name: 'length' }) &&
    path.isReferenced() &&
    !path.parentPath.isUpdateExpression()
  )
}

// A row may be read without a proxy if its only destination is another
// indexed store write. Do not expose a raw reference to user code.
function lowerIndexAssignments(refs: NodePath[]): boolean {
  const values = new Set<t.Node>()
  const reads: NodePath<t.MemberExpression>[] = []
  const writes: (() => void)[] = []
  for (const ref of refs) {
    const access = ref.parentPath
    if (!access?.isMemberExpression() || access.node.object !== ref.node) return false
    const { object, property } = access.node
    if (isLengthRead(access)) continue
    if (!access.node.computed || !t.isExpression(object)) return false
    // Identifier indices must themselves be ordinary numeric values.
    if (!t.isNumericLiteral(property)) {
      if (!t.isIdentifier(property)) return false
      const binding = ref.scope.getBinding(property.name)
      const type = binding?.identifier.typeAnnotation
      if (
        !binding?.constant ||
        !(
          (t.isTSTypeAnnotation(type) && t.isTSNumberKeyword(type.typeAnnotation)) ||
          (binding.path.isVariableDeclarator() && t.isNumericLiteral(binding.path.node.init))
        )
      )
        return false
    }
    const write = access.parentPath
    if (
      write.isAssignmentExpression({ operator: '=' }) &&
      write.node.left === access.node &&
      write.parentPath.isExpressionStatement()
    ) {
      const value = write.node.right
      values.add(value)
      writes.push(() => write.replaceWith(t.callExpression(t.identifier('__setItem'), [object, property, value])))
    } else {
      reads.push(access)
    }
  }
  if (!writes.length) return false
  for (const read of reads) {
    if (values.has(read.node)) continue
    const decl = read.parentPath
    if (!decl.isVariableDeclarator() || decl.node.init !== read.node || !t.isIdentifier(decl.node.id)) return false
    const binding = decl.scope.getBinding(decl.node.id.name)
    if (!binding?.constant || binding.kind !== 'const' || binding.referencePaths.some((ref) => !values.has(ref.node)))
      return false
  }
  for (const write of writes) write()
  return true
}

// Use the same write trap as a proxied row. Only unwrap a local list
// binding when all reads are length checks or indexed scalar writes.
export function lowerListWrites(methods: t.ObjectProperty[], list: string) {
  const file = t.file(t.program([t.expressionStatement(t.objectExpression(methods))]))
  const plans: WritePlan[] = []
  const collect = (path: RowLoop) => {
    const plan = planRowWrites(path, list)
    if (plan) plans.push(plan)
  }
  traverse(file, { ForStatement: collect, ForOfStatement: collect })
  // Keep the field access static for a lone counted loop. A second
  // eligible operation can share the traversal and its commit logic.
  const candidates = plans.filter((plan) => plan.canShare)
  const iterable = candidates.some((plan) => !plan.matched.index)
  const indexed = candidates.some((plan) => !!plan.matched.index)
  const editor =
    iterable || candidates.length > 1
      ? rowEditor(
          indexed,
          iterable,
          candidates.some((plan) => plan.replace),
        )
      : undefined
  for (const plan of plans) {
    if (editor && plan.canShare) sharedRowWrites(plan, indexed)
    else indexedRowWrites(plan)
  }
  traverse(file, {
    CallExpression(path) {
      const { callee } = path.node
      if (
        !t.isMemberExpression(callee) ||
        callee.computed ||
        !isOwnList(callee.object, list) ||
        !t.isIdentifier(callee.property) ||
        !['splice', 'push'].includes(callee.property.name)
      )
        return
      path.node.callee = t.identifier('__' + callee.property.name)
      path.node.arguments.unshift(t.identifier('__data'))
    },
    VariableDeclarator(path) {
      const { id, init } = path.node
      if (!t.isIdentifier(id) || !isOwnList(init, list)) return
      const binding = path.scope.getBinding(id.name)
      if (!binding?.constant || binding.kind !== 'const') return
      if (lowerIndexAssignments(binding.referencePaths)) {
        path.node.init = t.identifier('__data')
        return
      }
      const writes: (() => void)[] = []
      for (const ref of binding.referencePaths) {
        const access = ref.parentPath
        if (!access?.isMemberExpression() || access.node.object !== ref.node) return
        if (isLengthRead(access)) continue
        const index = access.node.property
        if (!access.node.computed || !t.isIdentifier(index)) return
        const loop = access.findParent((p) => p.isForStatement())
        if (!loop?.isForStatement() || !t.isVariableDeclaration(loop.node.init)) return
        const counter = ref.scope.getBinding(index.name)
        if (!counter || !loop.node.init.declarations.includes(counter.path.node as t.VariableDeclarator)) return
        const field = access.parentPath
        if (
          !field.isMemberExpression() ||
          field.node.object !== access.node ||
          field.node.computed ||
          !t.isIdentifier(field.node.property)
        )
          return
        const write = field.parentPath
        if (
          !write.isAssignmentExpression() ||
          write.node.left !== field.node ||
          !write.parentPath.isExpressionStatement() ||
          !write.parentPath.parentPath.isBlockStatement()
        )
          return
        const { operator, right } = write.node
        if (!scalarAssignments.has(operator)) return
        const key = field.node.property
        writes.push(() => {
          const row = ref.scope.generateUidIdentifier('row')
          const value =
            operator === '='
              ? right
              : t.binaryExpression(
                  operator.slice(0, -1) as t.BinaryExpression['operator'],
                  t.memberExpression(row, key),
                  right,
                )
          write.parentPath.replaceWithMultiple([
            t.variableDeclaration('const', [
              t.variableDeclarator(row, t.callExpression(t.identifier('__raw'), [access.node])),
            ]),
            t.expressionStatement(
              t.callExpression(t.memberExpression(t.identifier('__rowHandler'), t.identifier('set')), [
                row,
                t.stringLiteral(key.name),
                value,
              ]),
            ),
          ])
        })
      }
      if (!writes.length) return
      path.node.init = t.identifier('__data')
      for (const emit of writes) emit()
    },
  })
  return editor
}

export function replaceLeanPlaceholders(node: any, replacements: Record<string, Expression>): void {
  if (!node || typeof node !== 'object') return
  if (Array.isArray(node)) {
    for (let i = 0; i < node.length; i++) {
      if (isLeanPlaceholder(node[i], replacements)) node[i] = t.cloneNode(replacements[node[i].name], true)
      else replaceLeanPlaceholders(node[i], replacements)
    }
    return
  }
  for (const key of Object.keys(node)) {
    if (key === 'loc' || key === 'start' || key === 'end' || key === 'type') continue
    const value = node[key]
    if (isLeanPlaceholder(value, replacements)) node[key] = t.cloneNode(replacements[value.name], true)
    else replaceLeanPlaceholders(value, replacements)
  }
}

function isLeanPlaceholder(node: any, replacements: Record<string, Expression>): node is { name: string } {
  return t.isIdentifier(node) && Object.prototype.hasOwnProperty.call(replacements, node.name)
}
