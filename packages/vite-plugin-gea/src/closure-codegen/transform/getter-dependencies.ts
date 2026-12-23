import { t, traverse, type NodePath } from '../../utils/babel-interop.ts'

// Only specialize getters whose inputs are declared on this store. An
// indirect read (including a call through a user function) keeps the
// existing invalidate-on-any-write behavior.
const callbacks = new Set(['every', 'filter', 'find', 'findIndex', 'map', 'reduce', 'some', 'sort'])
const copies = new Set(['filter', 'slice', 'map'])

function isArrayField(field: t.ClassProperty) {
  const type = t.isTSTypeAnnotation(field.typeAnnotation) && field.typeAnnotation.typeAnnotation
  return (
    t.isArrayExpression(field.value) ||
    t.isTSArrayType(type) ||
    (t.isTSTypeReference(type) &&
      t.isIdentifier(type.typeName) &&
      ['Array', 'ReadonlyArray'].includes(type.typeName.name))
  )
}

function inputs(method: NodePath<t.ClassMethod>, arrays: Set<string>, strings: Set<string>): Set<string> | undefined {
  const names = new Set<string>()
  let safe = true
  method.get('body').traverse({
    TSTypeAnnotation(path) {
      path.skip()
    },
    ThisExpression(path) {
      const parent = path.parent
      if (
        (t.isMemberExpression(parent) || t.isOptionalMemberExpression(parent)) &&
        parent.object === path.node &&
        !parent.computed &&
        t.isIdentifier(parent.property)
      ) {
        names.add(parent.property.name)
      } else if (t.isVariableDeclarator(parent) && t.isObjectPattern(parent.id)) {
        for (const prop of parent.id.properties) {
          if (!t.isObjectProperty(prop) || prop.computed || !t.isIdentifier(prop.key) || !t.isIdentifier(prop.value)) {
            safe = false
            return
          }
          names.add(prop.key.name)
        }
      } else safe = false
    },
    ReferencedIdentifier(path) {
      if (!t.isIdentifier(path.node)) return
      const binding = path.scope.getBinding(path.node.name)
      if (!binding && path.node.name === 'undefined') return
      if (!binding?.path.findParent((p) => p === method)) safe = false
    },
    CallExpression(path) {
      const callee = path.node.callee
      if (!t.isMemberExpression(callee) || callee.computed || !t.isIdentifier(callee.property)) {
        safe = false
        return
      }
      const name = callee.property.name
      const object = callee.object
      // Only accept local callbacks. User functions and store methods can
      // read additional fields that are invisible in this getter.
      if (callbacks.has(name) && !t.isArrowFunctionExpression(path.node.arguments[0])) {
        safe = false
        return
      }
      if (['trim', 'toLowerCase', 'toUpperCase', 'localeCompare', 'includes'].includes(name)) {
        // String operations on known string fields and local callback data
        // are common in filters. Don't treat store methods or arbitrary
        // helper objects as built-ins just because the method name matches.
        if (
          t.isMemberExpression(object) &&
          t.isThisExpression(object.object) &&
          t.isIdentifier(object.property) &&
          (strings.has(object.property.name) || (name === 'includes' && arrays.has(object.property.name)))
        )
          return
        if (
          t.isMemberExpression(object) &&
          t.isIdentifier(object.object) &&
          path.scope.getBinding(object.object.name)?.kind === 'param'
        )
          return
        if (
          t.isCallExpression(object) &&
          t.isMemberExpression(object.callee) &&
          t.isIdentifier(object.callee.property) &&
          ['trim', 'toLowerCase', 'toUpperCase'].includes(object.callee.property.name)
        )
          return
        safe = false
        return
      }
      if (!callbacks.has(name) && !['slice', 'indexOf', 'at'].includes(name)) {
        safe = false
        return
      }
      // Every call in a chain is visited. sort() is safe only on a fresh copy.
      if (
        t.isCallExpression(object) &&
        t.isMemberExpression(object.callee) &&
        t.isIdentifier(object.callee.property) &&
        copies.has(object.callee.property.name)
      )
        return
      if (name === 'sort') {
        safe = false
        return
      }
      if (
        t.isMemberExpression(object) &&
        t.isThisExpression(object.object) &&
        t.isIdentifier(object.property) &&
        arrays.has(object.property.name)
      )
        return
      if (t.isIdentifier(object)) {
        const binding = path.scope.getBinding(object.name)
        if (
          binding?.constant &&
          binding.path.isVariableDeclarator() &&
          t.isThisExpression(binding.path.node.init) &&
          t.isObjectPattern(binding.path.node.id) &&
          binding.path.node.id.properties.some(
            (prop) =>
              t.isObjectProperty(prop) &&
              t.isIdentifier(prop.value, { name: object.name }) &&
              t.isIdentifier(prop.key) &&
              arrays.has(prop.key.name),
          )
        )
          return
      }
      safe = false
    },
    AssignmentExpression(path) {
      // A local accumulator (for example a grouped sum) is private to this read.
      const lhs = path.node.left
      if (t.isMemberExpression(lhs) && t.isIdentifier(lhs.object)) {
        const binding = path.scope.getBinding(lhs.object.name)
        if (
          binding?.constant &&
          binding.path.isVariableDeclarator() &&
          t.isObjectExpression(binding.path.node.init) &&
          binding.path.findParent((p) => p === method)
        )
          return
      }
      safe = false
    },
    Function(path) {
      if (!path.isArrowFunctionExpression() || path.node.async) safe = false
    },
    UnaryExpression(path) {
      if (path.node.operator === 'delete') safe = false
    },
    'Super|OptionalCallExpression|NewExpression|TaggedTemplateExpression|UpdateExpression|Class|ThrowStatement'() {
      safe = false
    },
  })
  return safe ? names : undefined
}

function plan(path: NodePath<t.ClassDeclaration>) {
  const fields = new Set<string>()
  const arrays = new Set<string>()
  const strings = new Set<string>()
  const getters = new Map<string, NodePath<t.ClassMethod>>()
  const dependencies = new Map<string, Set<string> | undefined>()
  for (const member of path.get('body.body') as NodePath[]) {
    if (!member.isClassMethod() && !member.isClassProperty()) return
    const node = member.node
    if (node.computed || !t.isIdentifier(node.key) || node.key.name === '__proto__') return
    const name = node.key.name
    if (member.isClassProperty()) {
      fields.add(name)
      if (isArrayField(member.node)) arrays.add(name)
      const annotation = member.node.typeAnnotation
      if (
        t.isStringLiteral(member.node.value) ||
        (t.isTSTypeAnnotation(annotation) && t.isTSStringKeyword(annotation.typeAnnotation))
      )
        strings.add(name)
    }
    if (member.isClassMethod({ kind: 'get' })) getters.set(name, member)
  }
  for (const [name, getter] of getters) dependencies.set(name, inputs(getter, arrays, strings))
  const deps = new Map<string, string[]>()
  function resolve(name: string, stack: Set<string>): string[] | undefined {
    if (fields.has(name)) return [name]
    if (deps.has(name)) return deps.get(name)
    const reads = dependencies.get(name)
    if (!reads || !reads.size || stack.has(name)) return
    stack.add(name)
    const sources = new Set<string>()
    for (const ref of reads) {
      const nested = resolve(ref, stack)
      if (!nested) return
      for (const field of nested) sources.add(field)
    }
    stack.delete(name)
    const result = Array.from(sources)
    deps.set(name, result)
    return result
  }
  const props: t.ObjectProperty[] = []
  for (const name of getters.keys()) {
    const sources = resolve(name, new Set())
    if (sources && sources.length < fields.size)
      props.push(t.objectProperty(t.identifier(name), t.arrayExpression(sources.map((s) => t.stringLiteral(s)))))
  }
  return props
}

export function addGetterDependencies(ast: t.File, stores: t.ClassDeclaration[]): boolean {
  if (!stores.some((c) => c.body.body.some((m) => t.isClassMethod(m, { kind: 'get' })))) return false
  let used = false
  traverse(ast, {
    ClassDeclaration(path) {
      if (
        !stores.includes(path.node) ||
        path.scope.hasBinding('GEA_GETTER_DEPS') ||
        path.scope.hasGlobal('GEA_GETTER_DEPS')
      )
        return
      const entries = plan(path)
      if (!entries?.length) return
      path.node.body.body.push(
        t.classProperty(
          t.identifier('GEA_GETTER_DEPS'),
          t.objectExpression([t.objectProperty(t.identifier('__proto__'), t.nullLiteral()), ...entries]),
          null,
          null,
          true,
          true,
        ),
      )
      used = true
    },
  })
  return used
}
