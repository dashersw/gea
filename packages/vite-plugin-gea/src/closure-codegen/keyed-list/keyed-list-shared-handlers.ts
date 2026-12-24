import type { BlockStatement, Statement } from '@babel/types'

import { t } from '../../utils/babel-interop.ts'

import type { EmitContext } from '../emit/emit-context.ts'

export function isLowercaseJsxTagRoot(el: any): boolean {
  if (!t.isJSXElement(el)) return false
  const name = el.openingElement?.name
  if (!name || name.type !== 'JSXIdentifier') return false
  const first = name.name.charAt(0)
  return first >= 'a' && first <= 'z'
}

// The list strategy becomes known after extracting the patch function.
// Keep the row bindings separate from the application handler until then.
export interface SharedRowHandler {
  id: t.Identifier
  fn: t.ArrowFunctionExpression
  slot: number
  node: t.Identifier
  index: t.Identifier
  usesIndex: boolean
  item?: t.Identifier
  original: t.Node
  block: t.BlockStatement
  prefix: Statement[]
  statements: Statement[]
}

function onlyReadsKey(body: t.Node, item: string, key: string): boolean {
  let safe = true
  t.traverse(body, (node, parents) => {
    if (!safe || !t.isIdentifier(node, { name: item })) return
    const access = parents.at(-1)?.node
    const parent = parents.at(-2)?.node
    if (
      !t.isMemberExpression(access) ||
      access.object !== node ||
      access.computed ||
      !t.isIdentifier(access.property, { name: key })
    ) {
      safe = false
      return
    }
    if (
      (t.isAssignmentExpression(parent) && parent.left === access) ||
      t.isUpdateExpression(parent) ||
      t.isUnaryExpression(parent, { operator: 'delete' }) ||
      (t.isCallExpression(parent) && parent.callee === access) ||
      t.isObjectProperty(parent) ||
      t.isArrayPattern(parent) ||
      t.isForXStatement(parent)
    )
      safe = false
  })
  return safe
}

function rowItem(node: t.Identifier) {
  return t.memberExpression(t.cloneNode(node), t.identifier('GEA_DOM_ITEM'), true)
}

function declare(id: t.Identifier, value: t.Expression): Statement {
  return t.variableDeclaration('const', [t.variableDeclarator(t.cloneNode(id), value)])
}

// Resolve an index in the current array. A second event in the same turn can
// see a splice before the DOM batch has been delivered. Ignore a stale target
// rather than passing -1 to a method that might splice the last row.
export function bindListView(handlers: SharedRowHandler[], view: t.Identifier, key: t.Identifier, list: t.Expression) {
  let needsItem = false
  for (const { node, index, usesIndex, item, original, block, prefix, statements } of handlers) {
    const reactive = item && !onlyReadsKey(original, item.name, key.name)
    if (!reactive && !usesIndex) continue
    const offset = t.callExpression(t.memberExpression(t.cloneNode(view), t.identifier('index')), [rowItem(node)])
    const bindings = [
      declare(index, offset),
      t.ifStatement(t.binaryExpression('<', t.cloneNode(index), t.numericLiteral(0)), t.returnStatement()),
    ]
    if (item) {
      // Let the store wrap the single row lazily when the reference escapes
      // or is written. Passing a key to another method needs no proxy.
      if (reactive) needsItem = true
      const value = reactive
        ? t.callExpression(t.memberExpression(t.cloneNode(view), t.identifier('item')), [t.cloneNode(index)])
        : rowItem(node)
      bindings.push(declare(item, value))
    }
    block.body = [...prefix, ...bindings, ...statements]
  }
  if (!needsItem) return t.objectExpression([])
  const i = t.identifier(
    t.isMemberExpression(list) && t.isIdentifier(list.object, { name: 'index' }) ? '_index' : 'index',
  )
  return t.objectExpression([
    t.objectProperty(
      t.identifier('item'),
      t.arrowFunctionExpression([i], t.memberExpression(t.cloneNode(list), t.cloneNode(i), true)),
    ),
  ])
}

let __sharedHandlerCounter = 0

export function extractSharedHandlersFromBlock(
  block: BlockStatement,
  itemName: string,
  idxParam: any,
  outerStmts: Statement[],
  ctx: EmitContext,
  handlers?: SharedRowHandler[],
): Map<string, string> {
  ctx.importsNeeded.add('GEA_DOM_ITEM')
  const idxName = t.isIdentifier(idxParam) ? idxParam.name : null
  for (const stmt of block.body) {
    if (!t.isVariableDeclaration(stmt)) continue
    for (const d of stmt.declarations) {
      if (!t.isIdentifier(d.id) || !d.init) continue
      if (!/^h\d+$/.test(d.id.name)) continue
      if (!t.isArrowFunctionExpression(d.init) && !t.isFunctionExpression(d.init)) continue
      const handlerFn = d.init
      const [param] = handlerFn.params
      if (handlerFn.params.length > 1 || (param && !t.isIdentifier(param))) continue
      const eventName = t.isIdentifier(param) ? param.name : ''
      const usesItem = eventName !== itemName && referencesIdentifier(handlerFn.body, itemName)
      const usesIndex = !!idxName && eventName !== idxName && referencesIdentifier(handlerFn.body, idxName)
      if (!usesItem && !usesIndex) continue
      const sharedId = t.identifier('__hm_' + __sharedHandlerCounter++)
      // The event may have any user-chosen name. Avoid introducing a
      // binding that shadows a free variable or a local in the handler.
      const taken = new Set([itemName, idxName])
      t.traverseFast(handlerFn, (node) => {
        if (t.isIdentifier(node)) taken.add(node.name)
      })
      const fresh = (name: string) => {
        while (taken.has(name)) name = '_' + name
        return t.identifier(name)
      }
      const eParam = eventName ? t.identifier(eventName) : fresh('e')
      const nId = fresh('n')
      const prefix: Statement[] = []
      if (ctx.embedded) {
        // Embedded events have a parent chain but no native composed path.
        prefix.push(
          t.variableDeclaration('let', [t.variableDeclarator(nId, t.memberExpression(eParam, t.identifier('target')))]),
          t.whileStatement(
            t.logicalExpression('&&', nId, t.binaryExpression('===', rowItem(nId), t.identifier('undefined'))),
            t.expressionStatement(
              t.assignmentExpression('=', nId, t.memberExpression(nId, t.identifier('parentNode'))),
            ),
          ),
        )
      } else {
        prefix.push(declare(nId, t.callExpression(t.identifier('eventRow'), [t.cloneNode(eParam)])))
      }
      prefix.push(t.ifStatement(t.unaryExpression('!', t.cloneNode(nId)), t.returnStatement()))
      const item = usesItem ? t.identifier(itemName) : undefined
      const index = usesIndex && idxName ? t.identifier(idxName) : fresh('index')
      const declarations: Statement[] = []
      if (item) declarations.push(declare(item, rowItem(nId)))
      if (usesIndex) {
        const children = t.memberExpression(
          t.memberExpression(nId, t.identifier('parentNode')),
          t.identifier('children'),
        )
        const arrayPrototype = t.memberExpression(t.identifier('Array'), t.identifier('prototype'))
        const indexOf = t.memberExpression(arrayPrototype, t.identifier('indexOf'))
        declarations.push(
          declare(index, t.callExpression(t.memberExpression(indexOf, t.identifier('call')), [children, nId])),
        )
      }
      const original = handlerFn.body
      const statements = t.isBlockStatement(original) ? original.body : [t.expressionStatement(original)]
      const body = t.blockStatement([...prefix, ...declarations, ...statements])
      const sharedArrow = t.arrowFunctionExpression([eParam], body, handlerFn.async)
      handlers?.push({
        id: sharedId,
        fn: sharedArrow,
        slot: Number(d.id.name.slice(1)),
        node: nId,
        index,
        usesIndex,
        item,
        original,
        block: body,
        prefix,
        statements,
      })
      outerStmts.push(t.variableDeclaration('const', [t.variableDeclarator(sharedId, sharedArrow)]))
      ;(d as any).__sharedHandlerId = sharedId.name
      d.init = t.cloneNode(sharedId)
    }
  }

  const localToShared = collectSharedHandlerAliases(block)
  if (localToShared.size > 0) {
    rewriteSharedHandlerReferences(block, localToShared)
    dropSharedHandlerAliases(block, new Set(localToShared.keys()))
  }
  return localToShared
}

function referencesIdentifier(node: any, name: string): boolean {
  if (!node || typeof node !== 'object') return false
  if (node.type === 'Identifier' && node.name === name) return true
  if (
    (node.type === 'FunctionExpression' ||
      node.type === 'FunctionDeclaration' ||
      node.type === 'ArrowFunctionExpression') &&
    Array.isArray(node.params)
  ) {
    for (const p of node.params) {
      if (p && p.type === 'Identifier' && p.name === name) return false
    }
  }
  for (const key of Object.keys(node)) {
    if (isMetadataKey(key)) continue
    const v = node[key]
    if (Array.isArray(v)) {
      for (const c of v) if (referencesIdentifier(c, name)) return true
    } else if (v && typeof v === 'object' && typeof v.type === 'string') {
      if (referencesIdentifier(v, name)) return true
    }
  }
  return false
}

function collectSharedHandlerAliases(block: BlockStatement): Map<string, string> {
  const localToShared = new Map<string, string>()
  for (const stmt of block.body) {
    if (!t.isVariableDeclaration(stmt)) continue
    for (const d of stmt.declarations) {
      const sid = (d as any).__sharedHandlerId as string | undefined
      if (sid && t.isIdentifier(d.id)) localToShared.set(d.id.name, sid)
    }
  }
  return localToShared
}

function rewriteSharedHandlerReferences(block: BlockStatement, localToShared: Map<string, string>): void {
  const rewriteId = (node: any): void => {
    if (!node || typeof node !== 'object') return
    if (Array.isArray(node)) {
      for (let i = 0; i < node.length; i++) {
        const c = node[i]
        if (c && t.isIdentifier(c) && localToShared.has(c.name)) node[i] = t.identifier(localToShared.get(c.name)!)
        else rewriteId(c)
      }
      return
    }
    if (t.isVariableDeclarator(node)) {
      rewriteValuePosition(node, 'init', localToShared, rewriteId)
      return
    }
    if (t.isMemberExpression(node)) {
      rewriteValuePosition(node, 'object', localToShared, rewriteId)
      if (node.computed) rewriteId(node.property)
      return
    }
    if (t.isObjectProperty(node)) {
      if (node.computed) rewriteValuePosition(node, 'key', localToShared, rewriteId)
      rewriteValuePosition(node, 'value', localToShared, rewriteId)
      return
    }
    for (const key of Object.keys(node)) {
      if (isMetadataKey(key)) continue
      const child = node[key]
      if (!child || typeof child !== 'object') continue
      if (t.isIdentifier(child) && localToShared.has(child.name))
        node[key] = t.identifier(localToShared.get(child.name)!)
      else rewriteId(child)
    }
  }
  for (const stmt of block.body) rewriteId(stmt)
}

function rewriteValuePosition(
  node: any,
  key: string,
  localToShared: Map<string, string>,
  recurse: (node: any) => void,
): void {
  const child = node[key]
  if (!child) return
  if (t.isIdentifier(child) && localToShared.has(child.name)) node[key] = t.identifier(localToShared.get(child.name)!)
  else recurse(child)
}

function dropSharedHandlerAliases(block: BlockStatement, dropDecls: Set<string>): void {
  block.body = block.body.filter((stmt) => {
    if (!t.isVariableDeclaration(stmt)) return true
    const kept = stmt.declarations.filter((d) => !(t.isIdentifier(d.id) && dropDecls.has(d.id.name)))
    if (kept.length === stmt.declarations.length) return true
    if (kept.length === 0) return false
    ;(stmt as any).declarations = kept
    return true
  })
}

function isMetadataKey(key: string): boolean {
  return (
    key === 'loc' ||
    key === 'start' ||
    key === 'end' ||
    key === 'range' ||
    key === 'type' ||
    key === 'leadingComments' ||
    key === 'trailingComments' ||
    key === 'innerComments' ||
    key === 'extra'
  )
}
