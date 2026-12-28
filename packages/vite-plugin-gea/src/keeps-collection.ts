import { parseModule } from './parse/parser.ts'
import { traverse, t } from './utils/babel-interop.ts'
import type { NodePath } from './utils/babel-interop.ts'

// A Map, a Set or a Date needs its part of the runtime only where a store
// can come to keep it. One that a module makes and uses up on the spot goes
// nowhere: `new Date().toISOString()`, `[...new Set(ids)]`, a local that is
// only read from. A module keeps one when it makes one that can go anywhere
// else: into a field, an argument, a return value, an export.

const KINDS = new Set(['Map', 'Set', 'Date'])

/** Functions that read what they are given and keep none of it. */
const READS = new Set(['Array.from', 'Object.fromEntries', 'JSON.stringify', 'String', 'Number', 'Boolean', 'isNaN'])

/** Methods that give a Map or a Set: the one they are called on, or a new one. */
const GIVES = new Set(['set', 'add', 'union', 'intersection', 'difference', 'symmetricDifference'])

function calleeName(callee: t.Node): string {
  if (t.isIdentifier(callee)) return callee.name
  if (
    t.isMemberExpression(callee) &&
    !callee.computed &&
    t.isIdentifier(callee.object) &&
    t.isIdentifier(callee.property)
  )
    return callee.object.name + '.' + callee.property.name
  return ''
}

/** A member of the value at `member.object` is read, written or called. */
function memberUsedUp(member: NodePath, seen: Set<object>): boolean {
  const node = member.node as t.MemberExpression
  const call = member.parentPath
  const called =
    !!call && (t.isCallExpression(call.node) || t.isOptionalCallExpression(call.node)) && call.node.callee === node
  if (!called) return true
  // A method named by an expression can be any of them.
  if (node.computed || !t.isIdentifier(node.property)) return false
  const name = node.property.name
  // What the call gives is the Map or the Set again, or another one.
  if (GIVES.has(name)) return usedUp(call!, seen)
  // `forEach` hands its callback the collection, as the third argument.
  if (name === 'forEach') {
    const fn = (call!.node as t.CallExpression).arguments[0]
    return t.isArrowFunctionExpression(fn) && fn.params.length < 3 && !fn.params.some((p) => t.isRestElement(p))
  }
  return true
}

/** The value at `path` goes nowhere a store could take it from. */
function usedUp(path: NodePath, seen: Set<object>): boolean {
  const parent = path.parentPath
  if (!parent) return false
  const node = path.node
  const p = parent.node
  // What only says the type of the value, and what passes it on.
  if (
    t.isTSAsExpression(p) ||
    t.isTSNonNullExpression(p) ||
    t.isTSSatisfiesExpression(p) ||
    t.isTSTypeAssertion(p) ||
    t.isParenthesizedExpression(p) ||
    t.isLogicalExpression(p) ||
    (t.isConditionalExpression(p) && p.test !== node)
  ) {
    return usedUp(parent, seen)
  }
  if ((t.isMemberExpression(p) || t.isOptionalMemberExpression(p)) && p.object === node)
    return memberUsedUp(parent, seen)
  // It is iterated, or it is turned to a number, a string or a boolean.
  if (
    t.isSpreadElement(p) ||
    (t.isForOfStatement(p) && p.right === node) ||
    t.isBinaryExpression(p) ||
    t.isUnaryExpression(p) ||
    t.isTemplateLiteral(p) ||
    t.isExpressionStatement(p) ||
    t.isConditionalExpression(p) ||
    ((t.isIfStatement(p) || t.isWhileStatement(p)) && p.test === node)
  ) {
    return true
  }
  // What an arrow function gives to `forEach` is dropped.
  if (t.isArrowFunctionExpression(p) && p.body === node) {
    const call = parent.parentPath?.node
    return (
      t.isCallExpression(call) &&
      call.arguments.includes(p) &&
      t.isMemberExpression(call.callee) &&
      !call.callee.computed &&
      t.isIdentifier(call.callee.property, { name: 'forEach' })
    )
  }
  // Another of its kind copies it, or a function reads it and keeps nothing.
  if (t.isNewExpression(p) && p.callee !== node && t.isIdentifier(p.callee) && KINDS.has(p.callee.name)) return true
  if (t.isCallExpression(p) && p.callee !== node && READS.has(calleeName(p.callee))) return true
  // A local has it: every use of the local.
  if (t.isVariableDeclarator(p) && p.init === node && t.isIdentifier(p.id)) {
    if (t.isExportNamedDeclaration(parent.parentPath?.parent)) return false
    const binding = parent.scope.getBinding(p.id.name)
    if (!binding || !binding.constant) return false
    if (seen.has(binding)) return true
    seen.add(binding)
    return binding.referencePaths.every((ref) => usedUp(ref, seen))
  }
  return false
}

/**
 * True when the module `code` makes a Map, a Set or a Date that a store can
 * come to keep. A module that cannot be read is taken to keep one.
 */
export function keepsCollection(code: string): boolean {
  let ast: t.File
  try {
    ast = parseModule(code)
  } catch {
    return true
  }
  let keeps = false
  const made = (path: NodePath): void => {
    if (usedUp(path, new Set())) return
    keeps = true
    path.stop()
  }
  traverse(ast, {
    NewExpression(path) {
      if (t.isIdentifier(path.node.callee) && KINDS.has(path.node.callee.name)) made(path)
    },
    CallExpression(path) {
      const name = calleeName(path.node.callee)
      if (name === 'Map.groupBy') made(path)
      // A copy of anything, a Map in it included.
      else if (name === 'structuredClone') {
        keeps = true
        path.stop()
      }
    },
    // Its instances are made under another name.
    Class(path) {
      const base = path.node.superClass
      if (t.isIdentifier(base) && KINDS.has(base.name)) {
        keeps = true
        path.stop()
      }
    },
  })
  return keeps
}
