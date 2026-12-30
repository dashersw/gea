import type { BlockStatement, Expression, Statement } from '@babel/types'

import { t } from '../../utils/babel-interop.ts'

import type { EmitContext } from './emit-context.ts'
import { trackedThunk } from './emit-content.ts'
import { compileJsxToBlock } from './emit-core.ts'
import { substituteBindings } from './emit-substitution.ts'
import { containsJsx, emitNodeFactoryCall, lowerJsxInExpression } from './emit-jsx-lowering.ts'
import { buildMapBranchFn } from './emit-map-branch.ts'
import { normalizeMultilineJsxText, type Slot } from '../generator.ts'

export function emitMountSlot(slot: Slot, stmts: Statement[], ctx: EmitContext): void {
  const anchorId = t.identifier('anchor' + slot.index)
  const tag: string = slot.payload.tag
  const attrs: any[] = slot.payload.attrs
  const children: any[] | undefined = slot.payload.children
  const propsObj = buildPropsObject(attrs, ctx)
  // If the component tag had JSX children, synthesize a `children` prop whose
  // value is a fresh Node on each read. Callers like `<Card>text</Card>` pass
  // children to the component's `{props.children}` slot.
  if (children && children.length > 0) {
    const meaningful = children.filter((c: any) => !(t.isJSXText(c) && /^\s*$/.test(c.value)))
    if (meaningful.length > 0) {
      const hasChildrenAttr = attrs.some(
        (a: any) => t.isJSXAttribute(a) && t.isJSXIdentifier(a.name, { name: 'children' }),
      )
      if (!hasChildrenAttr) {
        const childrenThunk = buildChildrenThunk(meaningful, ctx)
        if (childrenThunk) {
          ;(propsObj as any).properties.push(t.objectProperty(t.identifier('children'), childrenThunk))
          // What stands between the tags comes after every `{...object}`.
          for (const prop of (propsObj as any).properties) {
            if (!prop.computed || !t.isIdentifier(prop.key, { name: 'GEA_SPREAD' })) continue
            const list = t.isCallExpression(prop.value) ? prop.value.arguments[0] : prop.value
            for (const spread of list.elements) spread.elements[1].elements.push(t.stringLiteral('children'))
          }
        }
      }
    }
  }
  if (ctx.directClassComponents?.has(tag)) {
    emitDirectClassMount(tag, anchorId, propsObj, stmts, ctx, slot.index)
    return
  }
  // A component that is given `{...object}` gets its props from the runtime.
  const spread = ctx.web && attrs.some((attr: any) => t.isJSXSpreadAttribute(attr))
  if (ctx.directFactoryComponents?.has(tag) && !spread) {
    emitDirectFactoryMount(tag, anchorId, propsObj, attrs, stmts, ctx, slot.index)
    return
  }
  ctx.importsNeeded.add('mount')
  stmts.push(
    t.expressionStatement(
      t.callExpression(t.identifier('mount'), [
        t.identifier(tag),
        t.memberExpression(anchorId, t.identifier('parentNode')),
        propsObj,
        t.identifier(ctx.names.disposer),
        anchorId,
        t.thisExpression(),
      ]),
    ),
  )
}

function emitDirectClassMount(
  tag: string,
  anchorId: Expression,
  propsObj: Expression,
  stmts: Statement[],
  ctx: EmitContext,
  slotIndex: number,
): void {
  if (ctx.web) {
    // The runtime makes the component and puts it where the anchor stands.
    ctx.importsNeeded.add('placeClass')
    stmts.push(
      t.expressionStatement(
        t.callExpression(t.identifier('placeClass'), [
          t.identifier(tag),
          anchorId,
          t.identifier(ctx.names.disposer),
          t.thisExpression(),
          propsObj,
        ]),
      ),
    )
    return
  }
  ctx.importsNeeded.add('GEA_SET_PROPS')
  ctx.importsNeeded.add('GEA_PARENT_COMPONENT')
  const instId = t.identifier('__c' + slotIndex)
  const parentId = t.identifier('__p' + slotIndex)
  const setPropsId = t.identifier('__sp' + slotIndex)
  const elId = t.identifier('__el' + slotIndex)
  const setPropsRead = t.memberExpression(instId, t.identifier('GEA_SET_PROPS'), true)
  const setProps: Statement[] = ctx.web
    ? [t.expressionStatement(t.optionalCallExpression(setPropsRead, [propsObj], true))]
    : [
        t.variableDeclaration('const', [t.variableDeclarator(setPropsId, setPropsRead)]),
        t.ifStatement(
          t.binaryExpression('===', t.unaryExpression('typeof', setPropsId), t.stringLiteral('function')),
          t.expressionStatement(
            t.callExpression(t.memberExpression(setPropsId, t.identifier('call')), [instId, propsObj]),
          ),
        ),
      ]

  stmts.push(
    t.variableDeclaration('const', [
      t.variableDeclarator(parentId, t.memberExpression(anchorId, t.identifier('parentNode'))),
    ]),
    t.variableDeclaration('const', [t.variableDeclarator(instId, t.newExpression(t.identifier(tag), []))]),
    t.expressionStatement(
      t.assignmentExpression(
        '=',
        t.memberExpression(instId, t.identifier('GEA_PARENT_COMPONENT'), true),
        t.thisExpression(),
      ),
    ),
    // Registered before the child mounts: if `created()` or the template
    // throws, the scope that was mounting it still disposes what it built.
    t.expressionStatement(
      t.callExpression(t.memberExpression(t.identifier(ctx.names.disposer), t.identifier('add')), [
        t.arrowFunctionExpression([], t.callExpression(t.memberExpression(instId, t.identifier('dispose')), [])),
      ]),
    ),
    ...setProps,
    t.expressionStatement(t.callExpression(t.memberExpression(instId, t.identifier('render')), [parentId])),
    t.variableDeclaration('const', [t.variableDeclarator(elId, t.memberExpression(instId, t.identifier('el')))]),
    t.ifStatement(
      t.logicalExpression(
        '&&',
        t.cloneNode(elId, true),
        t.binaryExpression('===', t.memberExpression(anchorId, t.identifier('parentNode')), parentId),
      ),
      t.blockStatement([
        t.expressionStatement(
          t.callExpression(t.memberExpression(parentId, t.identifier('insertBefore')), [elId, anchorId]),
        ),
        ctx.web
          ? t.expressionStatement(t.callExpression(t.memberExpression(anchorId, t.identifier('remove')), []))
          : t.ifStatement(
              t.memberExpression(anchorId, t.identifier('parentNode')),
              t.expressionStatement(
                t.callExpression(
                  t.memberExpression(
                    t.memberExpression(anchorId, t.identifier('parentNode')),
                    t.identifier('removeChild'),
                  ),
                  [anchorId],
                ),
              ),
            ),
      ]),
    ),
  )
}

function emitDirectFactoryMount(
  tag: string,
  anchorId: Expression,
  propsObj: Expression,
  attrs: any[],
  stmts: Statement[],
  ctx: EmitContext,
  slotIndex: number,
): void {
  const thunksId = t.identifier('__th' + slotIndex)
  const propsId = t.identifier('__fp' + slotIndex)
  const keyId = t.identifier('__k' + slotIndex)
  const thunkId = t.identifier('__t' + slotIndex)
  const disposerId = t.identifier('__fd' + slotIndex)
  const outId = t.identifier('__out' + slotIndex)
  const directProps = hasChildrenAttr(attrs) ? null : buildDirectFactoryPropsObject(propsObj)

  if (directProps) {
    stmts.push(t.variableDeclaration('const', [t.variableDeclarator(propsId, directProps)]))
  } else {
    stmts.push(
      t.variableDeclaration('const', [t.variableDeclarator(thunksId, propsObj)]),
      t.variableDeclaration('const', [t.variableDeclarator(propsId, t.objectExpression([]))]),
      t.forInStatement(
        t.variableDeclaration('const', [t.variableDeclarator(keyId)]),
        thunksId,
        t.blockStatement([
          t.variableDeclaration('const', [
            t.variableDeclarator(thunkId, t.memberExpression(thunksId, t.cloneNode(keyId), true)),
          ]),
          t.ifStatement(
            t.binaryExpression('===', t.unaryExpression('typeof', thunkId), t.stringLiteral('function')),
            t.expressionStatement(
              t.callExpression(t.memberExpression(t.identifier('Object'), t.identifier('defineProperty')), [
                propsId,
                t.cloneNode(keyId),
                t.objectExpression([
                  t.objectProperty(t.identifier('enumerable'), t.booleanLiteral(true)),
                  t.objectProperty(t.identifier('configurable'), t.booleanLiteral(true)),
                  t.objectProperty(
                    t.identifier('get'),
                    t.arrowFunctionExpression([], t.callExpression(t.cloneNode(thunkId), [])),
                  ),
                ]),
              ]),
            ),
            t.expressionStatement(
              t.assignmentExpression('=', t.memberExpression(propsId, t.cloneNode(keyId), true), thunkId),
            ),
          ),
        ]),
      ),
    )
  }

  if (!directProps && hasChildrenAttr(attrs) && !keepsOwnNodes(propsObj, 'children')) {
    emitChildrenMemoizer(thunksId, propsId, stmts, slotIndex)
  }

  if (ctx.web) {
    // The runtime calls the component and puts what it gives where the anchor stands.
    ctx.importsNeeded.add('placeFn')
    stmts.push(
      t.expressionStatement(
        t.callExpression(t.identifier('placeFn'), [
          t.identifier(tag),
          propsId,
          t.identifier(ctx.names.disposer),
          anchorId,
        ]),
      ),
    )
    return
  }

  stmts.push(
    t.variableDeclaration('const', [
      t.variableDeclarator(
        disposerId,
        t.callExpression(t.memberExpression(t.identifier(ctx.names.disposer), t.identifier('child')), []),
      ),
    ]),
    t.variableDeclaration('const', [
      t.variableDeclarator(outId, t.callExpression(t.identifier(tag), [propsId, disposerId])),
    ]),
    t.ifStatement(
      ctx.web
        ? t.optionalMemberExpression(t.cloneNode(outId), t.identifier('nodeType'), false, true)
        : t.logicalExpression(
            '&&',
            t.cloneNode(outId),
            t.binaryExpression(
              '===',
              t.unaryExpression('typeof', t.memberExpression(outId, t.identifier('nodeType'))),
              t.stringLiteral('number'),
            ),
          ),
      t.blockStatement([
        t.expressionStatement(t.callExpression(t.memberExpression(anchorId, t.identifier('replaceWith')), [outId])),
        t.expressionStatement(
          t.callExpression(t.memberExpression(disposerId, t.identifier('add')), [
            t.arrowFunctionExpression(
              [],
              // A fragment gave its nodes away: it has no place to leave.
              ctx.web
                ? t.optionalCallExpression(t.memberExpression(outId, t.identifier('remove')), [], true)
                : t.blockStatement([
                    t.ifStatement(
                      t.memberExpression(outId, t.identifier('parentNode')),
                      t.expressionStatement(
                        t.callExpression(
                          t.memberExpression(
                            t.memberExpression(outId, t.identifier('parentNode')),
                            t.identifier('removeChild'),
                          ),
                          [outId],
                        ),
                      ),
                    ),
                  ]),
            ),
          ]),
        ),
      ]),
    ),
  )
}

function buildDirectFactoryPropsObject(propsObj: Expression): Expression | null {
  if (!t.isObjectExpression(propsObj)) return null
  const properties: any[] = []
  for (const prop of propsObj.properties) {
    if (!t.isObjectProperty(prop)) return null
    if (!t.isIdentifier(prop.key) && !t.isStringLiteral(prop.key)) return null
    if (!t.isArrowFunctionExpression(prop.value) || prop.value.params.length > 0) return null
    if (containsThisExpression(prop.value.body)) return null
    const body = t.isBlockStatement(prop.value.body)
      ? t.cloneNode(prop.value.body, true)
      : t.blockStatement([t.returnStatement(t.cloneNode(prop.value.body, true) as Expression)])
    properties.push(t.objectMethod('get', t.cloneNode(prop.key, true), [], body, prop.computed))
  }
  return t.objectExpression(properties)
}

function containsThisExpression(node: any): boolean {
  if (!node || typeof node !== 'object') return false
  if (t.isThisExpression(node)) return true
  if (Array.isArray(node)) return node.some(containsThisExpression)
  for (const key of Object.keys(node)) {
    if (key === 'loc' || key === 'start' || key === 'end' || key === 'type') continue
    if (containsThisExpression(node[key])) return true
  }
  return false
}

/** True when the prop `name` is a thunk that builds its nodes again when what it read changes. */
function keepsOwnNodes(propsObj: Expression, name: string): boolean {
  if (!t.isObjectExpression(propsObj)) return false
  return propsObj.properties.some(
    (prop) =>
      t.isObjectProperty(prop) &&
      t.isIdentifier(prop.key, { name }) &&
      t.isCallExpression(prop.value) &&
      t.isIdentifier(prop.value.callee, { name: 'trackedValue' }),
  )
}

function emitChildrenMemoizer(thunksId: Expression, propsId: Expression, stmts: Statement[], slotIndex: number): void {
  const cachedId = t.identifier('__ch' + slotIndex)
  const cacheNodeId = t.identifier('__chn' + slotIndex)
  const valueId = t.identifier('__chv' + slotIndex)
  const childrenMember = t.memberExpression(thunksId, t.identifier('children'))
  stmts.push(
    t.ifStatement(
      t.binaryExpression('===', t.unaryExpression('typeof', t.cloneNode(childrenMember)), t.stringLiteral('function')),
      t.blockStatement([
        t.variableDeclaration('let', [t.variableDeclarator(cachedId)]),
        t.variableDeclaration('let', [t.variableDeclarator(cacheNodeId, t.booleanLiteral(false))]),
        t.expressionStatement(
          t.callExpression(t.memberExpression(t.identifier('Object'), t.identifier('defineProperty')), [
            propsId,
            t.stringLiteral('children'),
            t.objectExpression([
              t.objectProperty(t.identifier('enumerable'), t.booleanLiteral(true)),
              t.objectProperty(t.identifier('configurable'), t.booleanLiteral(true)),
              t.objectProperty(
                t.identifier('get'),
                t.arrowFunctionExpression(
                  [],
                  t.blockStatement([
                    t.ifStatement(cacheNodeId, t.returnStatement(cachedId)),
                    t.variableDeclaration('const', [
                      t.variableDeclarator(valueId, t.callExpression(t.cloneNode(childrenMember), [])),
                    ]),
                    t.ifStatement(
                      t.logicalExpression(
                        '&&',
                        t.cloneNode(valueId),
                        t.binaryExpression(
                          '===',
                          t.unaryExpression('typeof', t.memberExpression(valueId, t.identifier('nodeType'))),
                          t.stringLiteral('number'),
                        ),
                      ),
                      t.blockStatement([
                        t.expressionStatement(t.assignmentExpression('=', cachedId, t.cloneNode(valueId))),
                        t.expressionStatement(t.assignmentExpression('=', cacheNodeId, t.booleanLiteral(true))),
                      ]),
                    ),
                    t.returnStatement(valueId),
                  ]),
                ),
              ),
            ]),
          ]),
        ),
      ]),
    ),
  )
}

function hasChildrenAttr(attrs: any[]): boolean {
  for (const attr of attrs) {
    if (t.isJSXAttribute(attr) && t.isJSXIdentifier(attr.name, { name: 'children' })) return true
  }
  return false
}

function nodeChildrenThunk(block: BlockStatement, ctx: EmitContext) {
  return t.arrowFunctionExpression([], ctx.embedded ? block : emitNodeFactoryCall(block, ctx))
}

/** Build a lazy children prop. The receiving component caches DOM nodes. */
function buildChildrenThunk(children: any[], ctx: EmitContext): Expression | null {
  if (children.length === 0) return null
  if (children.length === 1) {
    const c = children[0]
    if (t.isJSXText(c)) {
      return t.arrowFunctionExpression([], t.stringLiteral(normalizeMultilineJsxText(c.value)))
    }
    if (t.isJSXExpressionContainer(c)) {
      if (t.isJSXEmptyExpression(c.expression)) return null
      const substituted = substituteBindings(c.expression, ctx.bindings)
      // Special case: `xs.map(arrow => <JSX/>)` → compile as an inline
      // keyed-list wrapped in a span so the children prop resolves to a
      // single Node, not an array that has to go through fragment+remove/insert.
      if (
        t.isCallExpression(substituted) &&
        t.isMemberExpression(substituted.callee) &&
        !substituted.callee.computed &&
        t.isIdentifier(substituted.callee.property, { name: 'map' }) &&
        substituted.arguments.length >= 1 &&
        (t.isArrowFunctionExpression(substituted.arguments[0]) || t.isFunctionExpression(substituted.arguments[0]))
      ) {
        const arrow = substituted.arguments[0]
        const body: any = arrow.body
        const returned = t.isBlockStatement(body) ? body.body.find((s: any) => t.isReturnStatement(s))?.argument : body
        if (returned && (t.isJSXElement(returned) || t.isJSXFragment(returned))) {
          // Reuse buildMapBranchFn's structure: wrap branch fn invokes keyedList.
          // It returns an arrow `(d) => <span>...</span>`; we need `() => ...` instead.
          const branchFn = buildMapBranchFn(substituted, ctx) as any
          // branchFn.body is a BlockStatement returning the span; lift it into a no-arg thunk.
          return nodeChildrenThunk(branchFn.body, ctx)
        }
      }
      // An expression that builds elements, such as `{on ? <b /> : <i />}`:
      // a browser build builds them again when what it read changes, and
      // tells the component that shows them, as for any other prop.
      if (ctx.web && containsJsx(substituted)) return trackedThunk(substituted, ctx)
      // Otherwise lower any JSX inside the expression (arrow bodies, ternary, etc.).
      return t.arrowFunctionExpression([], lowerJsxInExpression(substituted, ctx) as Expression)
    }
    if (t.isJSXElement(c) || t.isJSXFragment(c)) {
      const block = compileJsxToBlock(c, ctx)
      return nodeChildrenThunk(block, ctx)
    }
    return null
  }
  // Multiple children — wrap in a JSX fragment and recursively compile.
  const frag = t.jsxFragment(t.jsxOpeningFragment(), t.jsxClosingFragment(), children)
  const block = compileJsxToBlock(frag, ctx)
  return nodeChildrenThunk(block, ctx)
}

/**
 * Wrap a block expression (one that returns a Node) in a memoizing IIFE so
 * callers get the same Node on every invocation. Required for `children`
 * thunks so that child components' `{props.children}` slots don't re-clone
 * each time they're accessed.
 *
 *   (() => { let __c; return () => __c ?? (__c = <block>) })()
 */
function memoizedThunk(block: any): Expression {
  const inner = t.arrowFunctionExpression([], block)
  // IIFE: `(() => { let __c; return () => __c ?? (__c = (<inner>)()) })()`
  // which evaluates to a memoized thunk.
  const memoFn = t.arrowFunctionExpression(
    [],
    t.logicalExpression(
      '??',
      t.identifier('__c'),
      t.assignmentExpression('=', t.identifier('__c'), t.callExpression(inner, [])),
    ),
  )
  const outer = t.arrowFunctionExpression(
    [],
    t.blockStatement([
      t.variableDeclaration('let', [t.variableDeclarator(t.identifier('__c'))]),
      t.returnStatement(memoFn),
    ]),
  )
  return t.callExpression(outer, [])
}

/**
 * Build props for `mount()`: a `Record<string, () => any>` of thunks. Substitutes
 * destructured identifiers via ctx.bindings so thunks close over live sources.
 */
function buildPropsObject(attrs: any[], ctx: EmitContext): Expression {
  const properties: any[] = []
  // Each `{...object}`: how the object is read, and how many props stand before it.
  const spreads: [read: Expression, at: number][] = []
  const names: string[] = []
  for (const attr of attrs) {
    if (t.isJSXSpreadAttribute(attr)) {
      // A browser build looks a prop up in the object when the prop is read.
      if (ctx.web) {
        const sub = substituteBindings(attr.argument, ctx.bindings)
        spreads.push([t.arrowFunctionExpression([], lowerJsxInExpression(sub, ctx) as Expression), names.length])
      }
      continue
    }
    if (!t.isJSXAttribute(attr)) continue
    let name: string
    if (t.isJSXIdentifier(attr.name)) name = attr.name.name
    else if (t.isJSXNamespacedName(attr.name)) name = `${attr.name.namespace.name}:${attr.name.name.name}`
    else continue
    if (name === 'key') continue // consumed by keyedList, not a component prop
    let value: Expression
    let wrapMemo = false
    let tracked: Expression | null = null
    if (!attr.value) value = t.booleanLiteral(true)
    else if (t.isStringLiteral(attr.value)) value = t.stringLiteral(attr.value.value)
    else if (t.isJSXExpressionContainer(attr.value)) {
      const sub = substituteBindings(attr.value.expression, ctx.bindings)
      // Detect raw JSX inside the expression tree BEFORE lowering — if present,
      // the thunk builds Nodes and should memoize so repeat reads of the prop
      // don't reconstruct (breaks `items={[{content: <JSX/>}]}` patterns).
      wrapMemo = containsJsx(sub)
      // A browser build builds the nodes again when what the expression read
      // changes, and tells whoever read the prop.
      if (wrapMemo && ctx.web) tracked = trackedThunk(sub, ctx)
      value = tracked ? t.nullLiteral() : (lowerJsxInExpression(sub, ctx) as Expression)
    } else continue
    const thunk = tracked
      ? tracked
      : wrapMemo
        ? memoizedThunk(t.blockStatement([t.returnStatement(value)]))
        : t.arrowFunctionExpression([], value)
    // Use a string-literal key for names that aren't valid JS identifiers
    // (e.g. `data-product-id`, `aria-label`, `xml:lang`).
    const isValidIdent = /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(name)
    const keyNode = isValidIdent ? t.identifier(name) : t.stringLiteral(name)
    properties.push(t.objectProperty(keyNode, thunk, /* computed */ false))
    names.push(name)
  }
  if (spreads.length) {
    ctx.importsNeeded.add('GEA_SPREAD')
    const list = t.arrayExpression(
      spreads.map(([read, at]) =>
        t.arrayExpression([read, t.arrayExpression(names.slice(at).map((name) => t.stringLiteral(name)))]),
      ),
    )
    // In a browser the list comes with the code that reads it: a build with
    // no `{...object}` on a component carries none of it.
    if (ctx.web) ctx.importsNeeded.add('spreadProps')
    properties.push(
      t.objectProperty(
        t.identifier('GEA_SPREAD'),
        ctx.web ? t.callExpression(t.identifier('spreadProps'), [list]) : list,
        /* computed */ true,
      ),
    )
  }
  return t.objectExpression(properties)
}
