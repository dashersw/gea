import { t, traverse, type NodePath } from '../../utils/babel-interop.ts'
import { isScalarType, isStableScalar } from './list-store-codegen.ts'

function arrayType(type: t.TSType | undefined): boolean {
  return t.isTSArrayType(type) || (t.isTSTypeReference(type) && t.isIdentifier(type.typeName, { name: 'Array' }))
}

function arrayField(field: t.ClassProperty, scope: NodePath['scope']): boolean {
  if (t.isArrayExpression(field.value)) return true
  if (t.isTSTypeAnnotation(field.typeAnnotation) && arrayType(field.typeAnnotation.typeAnnotation)) return true
  if (!t.isIdentifier(field.value)) return false
  const binding = scope.getBinding(field.value.name)
  return !!binding?.constant && binding.path.isVariableDeclarator() && t.isArrayExpression(binding.path.node.init)
}

function fieldFor(store: t.ClassDeclaration, property: t.Node) {
  return store.body.body.find(
    (member): member is t.ClassProperty =>
      t.isClassProperty(member) && !member.static && !member.computed && t.isNodesEquivalent(member.key, property),
  )
}

// Only a primitive can be compared identically before and after wrapping
// the candidate row. A getter or a reference-valued field must stay on the
// normal path. Keep the predicate itself so an empty array never reads a
// second field and the dependency tracker observes the original reads.
function scalarOperand(path: NodePath, store: t.ClassDeclaration, value: t.Expression): boolean {
  if (isStableScalar(path.scope, value)) return true
  if (!t.isMemberExpression(value) || !t.isThisExpression(value.object) || value.computed) return false
  const field = fieldFor(store, value.property)
  if (!field) return false
  if (t.isTSTypeAnnotation(field.typeAnnotation)) return isScalarType(field.typeAnnotation.typeAnnotation)
  return !!field.value && !t.isIdentifier(field.value) && isStableScalar(path.scope, field.value)
}

function testsField(path: NodePath, store: t.ClassDeclaration, test: t.Node, row: string): boolean {
  if (t.isUnaryExpression(test, { operator: '!' })) return testsField(path, store, test.argument, row)
  if (t.isLogicalExpression(test) && test.operator !== '??') {
    return testsField(path, store, test.left, row) && testsField(path, store, test.right, row)
  }
  if (t.isBinaryExpression(test) && (test.operator === '===' || test.operator === '!==')) {
    if (t.isIdentifier(test.right, { name: row }) || !scalarOperand(path, store, test.right)) return false
    test = test.left
  }
  return (
    t.isMemberExpression(test) &&
    !test.computed &&
    t.isIdentifier(test.object, { name: row }) &&
    t.isIdentifier(test.property)
  )
}

// Preserve class identity and public observation. This works independently
// of the store's base class, other fields, exports and derived properties.
export function lowerListSearches(
  ast: t.File,
  stores: ReadonlyMap<t.ClassDeclaration, 'CompiledLeanStore' | 'CompiledStore'>,
): string[] {
  const available = new Set(['findStoreRow', 'countStoreRows', 'filterStoreRows'])
  t.traverseFast(ast, (node) => {
    if (t.isIdentifier(node)) available.delete(node.name)
  })
  const used = new Set<string>()
  traverse(ast, {
    CallExpression(path) {
      const { callee, arguments: args } = path.node
      if (
        !t.isMemberExpression(callee) ||
        callee.computed ||
        !t.isIdentifier(callee.property) ||
        !['find', 'findIndex', 'filter'].includes(callee.property.name)
      )
        return
      const list = callee.object
      if (
        !t.isMemberExpression(list) ||
        list.computed ||
        !t.isThisExpression(list.object) ||
        !t.isIdentifier(list.property)
      )
        return
      const method = path.getFunctionParent()
      if (!method?.isClassMethod({ static: false }) || (method.node.kind !== 'method' && method.node.kind !== 'get'))
        return
      const owner = method.parentPath.parentPath
      if (!owner?.isClassDeclaration() || !stores.has(owner.node)) return
      const field = fieldFor(owner.node, list.property)
      if (!field || !arrayField(field, owner.scope)) return
      const [predicate] = args
      if (
        args.length !== 1 ||
        !t.isArrowFunctionExpression(predicate) ||
        predicate.async ||
        predicate.params.length !== 1
      )
        return
      const [row] = predicate.params
      if (!t.isIdentifier(row) || !testsField(path, owner.node, predicate.body, row.name)) return
      const filter = callee.property.name === 'filter'
      let helper = filter ? 'countStoreRows' : 'findStoreRow'
      let target: NodePath = path
      // Only a lean store normalizes array elements on assignment. If the
      // assignment value escapes, its callers must still see tracked rows.
      const parent = path.parentPath
      if (
        filter &&
        parent.isAssignmentExpression({ operator: '=' }) &&
        parent.node.right === path.node &&
        parent.parentPath.isExpressionStatement() &&
        t.isNodesEquivalent(parent.node.left, list) &&
        stores.get(owner.node) === 'CompiledLeanStore'
      ) {
        helper = 'filterStoreRows'
      } else if (filter) {
        const length = path.parentPath
        if (
          !length.isMemberExpression() ||
          length.node.computed ||
          length.node.object !== path.node ||
          !t.isIdentifier(length.node.property, { name: 'length' }) ||
          !length.isReferenced() ||
          length.parentPath.isUpdateExpression() ||
          length.parentPath.isUnaryExpression({ operator: 'delete' })
        )
          return
        target = length
      }
      if (!available.has(helper)) return
      const inputs: t.Expression[] = [list, predicate]
      if (callee.property.name === 'findIndex') inputs.push(t.booleanLiteral(true))
      target.replaceWith(t.callExpression(t.identifier(helper), inputs))
      used.add(helper)
    },
  })
  return [...used]
}

// Accept a declared array or one entry in a typed dictionary of arrays.
// Following a const alias is safe even if a different array is assigned
// to the same property later: the call still uses the original binding.
function rowField(path: NodePath, store: t.ClassDeclaration, receiver: t.Expression): string | undefined {
  let list = receiver
  if (t.isIdentifier(list)) {
    const binding = path.scope.getBinding(list.name)
    if (!binding?.constant || binding.kind !== 'const' || !binding.path.isVariableDeclarator()) return
    if (binding.path.getFunctionParent() !== path.getFunctionParent()) return
    const init = binding.path.node.init
    if (!init) return
    list = init
  }
  if (!t.isMemberExpression(list)) return
  const nested = t.isMemberExpression(list.object)
  const base = nested ? list.object : list
  if (
    !t.isMemberExpression(base) ||
    base.computed ||
    !t.isThisExpression(base.object) ||
    !t.isIdentifier(base.property)
  )
    return
  const field = fieldFor(store, base.property)
  if (!field) return
  if (!nested) return arrayField(field, path.scope) ? base.property.name : undefined
  if (!t.isTSTypeAnnotation(field.typeAnnotation)) return
  const type = field.typeAnnotation.typeAnnotation
  if (!t.isTSTypeReference(type) || !t.isIdentifier(type.typeName, { name: 'Record' })) return
  const rows = type.typeParameters?.params[1]
  if (arrayType(rows)) return base.property.name
}

export function lowerRowAssignments(ast: t.File, stores: t.ClassDeclaration[]): boolean {
  let available = true
  t.traverseFast(ast, (node) => {
    if (t.isIdentifier(node, { name: 'assignLeanRows' })) available = false
  })
  if (!available) return false
  let used = false
  traverse(ast, {
    CallExpression(path) {
      const { callee, arguments: args } = path.node
      if (
        !t.isMemberExpression(callee) ||
        callee.computed ||
        !t.isIdentifier(callee.property, { name: 'forEach' }) ||
        !t.isExpression(callee.object) ||
        args.length !== 1
      )
        return
      const [fn] = args
      if (!t.isArrowFunctionExpression(fn) || fn.async || fn.params.length !== 1 || !t.isIdentifier(fn.params[0]))
        return
      const body = fn.body
      const block = t.isBlockStatement(body)
      const write = block
        ? body.body.length === 1 && t.isExpressionStatement(body.body[0]) && body.body[0].expression
        : body
      if (
        !write ||
        !t.isAssignmentExpression(write, { operator: '=' }) ||
        !t.isMemberExpression(write.left) ||
        write.left.computed ||
        !t.isIdentifier(write.left.object, { name: fn.params[0].name }) ||
        !t.isIdentifier(write.left.property) ||
        t.isIdentifier(write.right, { name: fn.params[0].name }) ||
        !isStableScalar(path.scope, write.right)
      )
        return
      const method = path.getFunctionParent()
      if (!method?.isClassMethod({ static: false, kind: 'method' })) return
      const owner = method.parentPath.parentPath
      if (!owner?.isClassDeclaration() || !stores.includes(owner.node)) return
      const root = rowField(path, owner.node, callee.object)
      if (!root) return
      path.replaceWith(
        t.callExpression(t.identifier('assignLeanRows'), [
          t.thisExpression(),
          t.stringLiteral(root),
          callee.object,
          t.stringLiteral(write.left.property.name),
          write.right,
          ...(block ? [t.booleanLiteral(true)] : []),
        ]),
      )
      used = true
    },
  })
  return used
}
