import type { ClassDeclaration, FunctionDeclaration, Node } from '@babel/types'
import { isAssignmentTarget } from '../emit/emit-substitution.ts'
import { t, traverse, type NodePath } from '../../utils/babel-interop.ts'

// null means the props bag escapes or a write uses an unknown key.
// An empty list means no write support is needed.
export type PropWrites = string[] | null

function keyName(key: Node, computed: boolean): string | undefined {
  if (!computed && t.isIdentifier(key)) return key.name
  if (t.isStringLiteral(key) || t.isNumericLiteral(key)) return String(key.value)
}

export function propWrites(decl: ClassDeclaration | FunctionDeclaration): PropWrites {
  const keys = new Set<string>()
  const seen = new Set<Node>()
  let all = false

  function binding(id: Node, scope: NodePath['scope'], name?: string) {
    if (!t.isIdentifier(id)) return
    const variable = scope.getBinding(id.name)
    if (!variable || seen.has(variable.identifier)) return
    seen.add(variable.identifier)
    if (name !== undefined) {
      if (variable.constantViolations.length) keys.add(name)
    } else {
      for (const ref of variable.referencePaths) inspect(ref)
    }
  }

  function pattern(node: Node, scope: NodePath['scope']) {
    if (t.isAssignmentPattern(node)) node = node.left
    if (t.isIdentifier(node)) binding(node, scope)
    if (!t.isObjectPattern(node)) return
    for (const prop of node.properties) {
      if (!t.isObjectProperty(prop)) continue
      const name = keyName(prop.key, prop.computed)
      const target = t.isAssignmentPattern(prop.value) ? prop.value.left : prop.value
      if (name !== undefined) binding(target, scope, name)
      else if (t.isIdentifier(target) && scope.getBinding(target.name)?.constantViolations.length) all = true
    }
  }

  function inspect(ref: NodePath) {
    const parent = ref.parentPath
    if (!parent) return
    if ((parent.isMemberExpression() || parent.isOptionalMemberExpression()) && ref.key === 'object') {
      if (!isAssignmentTarget(parent)) return
      const name = keyName(parent.node.property, parent.node.computed)
      if (name === undefined) all = true
      else keys.add(name)
    } else if (parent.isVariableDeclarator() && ref.key === 'init') {
      pattern(parent.node.id, parent.scope)
    } else if (parent.isTSAsExpression() || parent.isTSNonNullExpression() || parent.isTSTypeAssertion()) {
      inspect(parent)
    } else if (!parent.isSpreadElement() && !parent.isJSXSpreadAttribute()) {
      all = true
    }
  }

  // Inspect source bindings before lowering erases destructuring and introduces
  // synthetic reads of the entire props bag in reactive helper calls.
  traverse(t.file(t.program([decl])), {
    FunctionDeclaration(path: NodePath<t.FunctionDeclaration>) {
      if (path.node === decl && path.node.params[0]) pattern(path.node.params[0], path.scope)
    },
    ClassMethod(path: NodePath<t.ClassMethod>) {
      if (
        path.parentPath.parent === decl &&
        !path.node.static &&
        t.isIdentifier(path.node.key) &&
        ['template', 'created'].includes(path.node.key.name) &&
        path.node.params[0]
      ) {
        pattern(path.node.params[0], path.scope)
      }
    },
    ThisExpression(path: NodePath<t.ThisExpression>) {
      if (!t.isClassDeclaration(decl)) return
      const parent = path.parentPath
      if ((parent.isMemberExpression() || parent.isOptionalMemberExpression()) && path.key === 'object') {
        if (keyName(parent.node.property, parent.node.computed) === 'props') inspect(parent)
      } else if (
        parent.isVariableDeclarator() &&
        path.key === 'init' &&
        t.isObjectPattern(parent.node.id) &&
        parent.node.id.properties.every((prop) => t.isObjectProperty(prop) && keyName(prop.key, prop.computed))
      ) {
        // `const { editing, props } = this` takes fields out of the instance,
        // which stays where it is. Only `props` is the bag.
        for (const prop of parent.node.id.properties) {
          if (t.isObjectProperty(prop) && keyName(prop.key, prop.computed) === 'props') {
            pattern(prop.value, parent.scope)
          }
        }
      } else {
        // A retained instance (e.g. Child.instance = this) permits external writes.
        all = true
      }
    },
  })
  return all ? null : [...keys]
}
