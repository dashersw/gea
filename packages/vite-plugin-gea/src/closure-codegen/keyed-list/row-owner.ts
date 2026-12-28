import type { Node } from '@babel/types'

import { t } from '../../utils/babel-interop.ts'
import type { EmitContext } from '../emit/emit-context.ts'

// A row is built by one component instance. It may move to the list of
// another instance of the same component only when nothing in it depends on
// which instance built it. This module answers that from the row callback as
// the user wrote it. Whatever it cannot place counts as a dependency.

type Scope = Set<string>
type Take = (name: string) => void

// Type positions name no values.
const TYPE_KEYS = new Set([
  'typeAnnotation',
  'typeParameters',
  'typeArguments',
  'returnType',
  'superTypeParameters',
  'implements',
  'predicate',
])

function children(node: Node, visit: (child: Node) => void): void {
  for (const key of t.VISITOR_KEYS[node.type] ?? []) {
    if (TYPE_KEYS.has(key)) continue
    const value = (node as unknown as Record<string, unknown>)[key]
    if (Array.isArray(value)) {
      for (const child of value) if (child && typeof child.type === 'string') visit(child)
    } else if (value && typeof (value as Node).type === 'string') visit(value as Node)
  }
}

function bound(pattern: Node | null | undefined, take: Take): void {
  if (!pattern) return
  const target = t.isTSParameterProperty(pattern) ? pattern.parameter : pattern
  for (const name of Object.keys(t.getBindingIdentifiers(target))) take(name)
}

/** The names a node declares itself, apart from those of the nodes inside it. */
function declares(node: Node, take: Take): void {
  if (t.isFunction(node)) {
    for (const param of node.params) bound(param, take)
    if ((t.isFunctionDeclaration(node) || t.isFunctionExpression(node)) && node.id) take(node.id.name)
  } else if (t.isVariableDeclarator(node)) bound(node.id, take)
  else if (t.isClass(node) || t.isTSEnumDeclaration(node)) {
    if (node.id) take(node.id.name)
  } else if (t.isCatchClause(node)) bound(node.param, take)
  else if (t.isImportDeclaration(node)) for (const specifier of node.specifiers) take(specifier.local.name)
}

function declaresAtTop(statement: Node, take: Take): void {
  const node =
    (t.isExportNamedDeclaration(statement) || t.isExportDefaultDeclaration(statement)) && statement.declaration
      ? statement.declaration
      : statement
  if (t.isVariableDeclaration(node)) for (const declarator of node.declarations) bound(declarator.id, take)
  else if (t.isImportDeclaration(node)) for (const specifier of node.specifiers) take(specifier.local.name)
  else if ((t.isFunctionDeclaration(node) || t.isClassDeclaration(node) || t.isTSEnumDeclaration(node)) && node.id)
    take(node.id.name)
}

/**
 * The names the sources declare below their top level: parameters, locals,
 * nested functions and classes, catch parameters. A reference to one of them
 * from a row may mean a value of the component around the row. A name that is
 * also declared at the top level stays in the set.
 */
export function nestedNames(sources: Node[]): Set<string> {
  const count = new Map<string, number>()
  const add =
    (by: number): Take =>
    (name) =>
      count.set(name, (count.get(name) ?? 0) + by)
  const all = (node: Node): void => {
    declares(node, add(1))
    children(node, all)
  }
  for (const source of sources) {
    all(source)
    const top = t.isFile(source) ? source.program : source
    if (t.isProgram(top)) for (const statement of top.body) declaresAtTop(statement, add(-1))
    else declaresAtTop(top, add(-1))
  }
  const nested = new Set<string>()
  count.forEach((n, name) => {
    if (n > 0) nested.add(name)
  })
  return nested
}

/** `var` declarations belong to the function around them. */
function hoisted(node: Node, scope: Scope): void {
  if (t.isFunction(node) || t.isClass(node)) return
  if (t.isVariableDeclaration(node) && node.kind === 'var') {
    for (const declarator of node.declarations) bound(declarator.id, (name) => scope.add(name))
  }
  children(node, (child) => hoisted(child, scope))
}

/** What a block declares for itself: `let`, `const`, functions and classes. */
function blockScope(statements: Array<Node | null | undefined>): Scope {
  const scope: Scope = new Set()
  const take: Take = (name) => scope.add(name)
  for (const statement of statements) {
    if (!statement) continue
    if (t.isVariableDeclaration(statement)) for (const declarator of statement.declarations) bound(declarator.id, take)
    else if ((t.isFunctionDeclaration(statement) || t.isClassDeclaration(statement)) && statement.id)
      take(statement.id.name)
  }
  return scope
}

interface Found {
  /** A name used in the callback and declared outside it. */
  free: Take
  /** Something that belongs to the component instance for certain. */
  owner: () => void
}

function walk(node: Node, parent: Node | null, grand: Node | null, scopes: Scope[], found: Found): void {
  if (t.isThisExpression(node) || t.isSuper(node) || t.isMetaProperty(node)) return found.owner()
  if (t.isIdentifier(node)) {
    if (parent && !t.isReferenced(node, parent, grand ?? undefined)) return
    if (!scopes.some((scope) => scope.has(node.name))) found.free(node.name)
    return
  }
  if (t.isJSXOpeningElement(node)) {
    // A component keeps the component that mounted it as its parent.
    if (!t.isJSXIdentifier(node.name) || !/^[a-z]/.test(node.name.name)) found.owner()
    // A ref is stored on the component.
    for (const attr of node.attributes) {
      if (t.isJSXAttribute(attr) && t.isJSXIdentifier(attr.name, { name: 'ref' })) found.owner()
    }
  }
  const inside = (child: Node, inner: Scope[]): void => walk(child, node, parent, inner, found)

  if (t.isFunction(node)) {
    // Parameter defaults see the parameters, not the locals of the body.
    const params: Scope = new Set()
    for (const param of node.params) bound(param, (name) => params.add(name))
    if (t.isFunctionExpression(node) && node.id) params.add(node.id.name)
    const withParams = [...scopes, params]
    const locals: Scope = new Set()
    hoisted(node.body, locals)
    const withLocals = [...withParams, locals]
    children(node, (child) => inside(child, child === node.body ? withLocals : withParams))
    return
  }

  let inner = scopes
  if (t.isBlockStatement(node) || t.isStaticBlock(node)) inner = [...scopes, blockScope(node.body)]
  else if (t.isSwitchStatement(node)) inner = [...scopes, blockScope(node.cases.flatMap((c) => c.consequent))]
  else if (t.isForStatement(node)) inner = [...scopes, blockScope([node.init])]
  else if (t.isForInStatement(node) || t.isForOfStatement(node)) inner = [...scopes, blockScope([node.left])]
  else if (t.isCatchClause(node)) {
    const scope: Scope = new Set()
    bound(node.param, (name) => scope.add(name))
    inner = [...scopes, scope]
  } else if (t.isClassExpression(node) && node.id) inner = [...scopes, new Set([node.id.name])]
  children(node, (child) => inside(child, inner))
}

/**
 * Whether a row built by this callback can depend on the component instance
 * that renders it: through `this`, through a name from the component's own
 * scope (a prop, a local, a helper declared in the template), or through a
 * component in the row. A name counts as free of the component only when the
 * file uses it and declares it nowhere below the top level, so that it can
 * only be a module binding or a global.
 */
export function rowReadsOwner(callback: Node | null | undefined, ctx: EmitContext): boolean {
  const { used, nested } = ctx.names
  if (!callback || !nested || !t.isFunction(callback)) return true
  let reads = false
  walk(callback, null, null, [], {
    owner: () => (reads = true),
    free: (name) => {
      if (name === 'arguments' || !used.has(name) || nested.has(name) || ctx.bindings.has(name)) reads = true
    },
  })
  return reads
}
