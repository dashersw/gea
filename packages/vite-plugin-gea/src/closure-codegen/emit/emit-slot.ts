import type { Expression, Statement } from '@babel/types'

import { t } from '../../utils/babel-interop.ts'

import { emitConditionalSlot } from './emit-conditional.ts'
import type { EmitContext } from './emit-context.ts'
import { contentCall } from './emit-content.ts'
import { containsJsx } from './emit-jsx-lowering.ts'
import { substituteBindings } from './emit-substitution.ts'
import { emitKeyedListSlot } from '../keyed-list/emit-keyed-list.ts'
import { emitMountSlot } from './emit-mount.ts'
import { expressionToPathOrGetter } from './emit-reactive-source.ts'
import { emitEventInstall } from './emit-event-install.ts'
import { eventHandlerNeedsCurrentTarget } from './emit-event-current-target.ts'
import { normalizeEventAttrName, type Slot } from '../generator.ts'
import { classifyAttrKind, STATE_PROPERTIES, styleKeysOverlap } from '../generator/generator-attrs.ts'
import { attrWrite } from '../utils/attr-write.ts'
import { plainText, textWrite } from '../utils/child-text.ts'

export function emitSlot(slot: Slot, stmts: Statement[], ctx: EmitContext): void {
  // Substitute destructured identifiers with their source expressions so tracking works
  slot.expr = substituteBindings(slot.expr, ctx.bindings)
  if (slot.kind === 'text') {
    const markerId = t.identifier('marker' + slot.index)
    const textId = t.identifier('t' + slot.index)
    // A browser build shows every value that is not a plain scalar through
    // the generic content slot.
    const content = !!ctx.web && !ctx.oneShotProps && !canUseScalarTextHelper(slot.expr as Expression)
    const pathOrGetter = content ? null : expressionToPathOrGetter(slot.expr, ctx)
    if ((slot as any).directText) {
      // Template HTML emitted a text-node placeholder at this position;
      // the marker walk already points at the Text node. Skip createTextNode
      // + replaceWith entirely — alias `t<N>` = `marker<N>` so reactiveText
      // / patchRow emission stays identical to the comment-marker path.
      stmts.push(t.variableDeclaration('const', [t.variableDeclarator(textId, markerId)]))
    } else if (ctx.web) {
      // The runtime puts an empty text where the marker stands.
      ctx.importsNeeded.add('textAt')
      stmts.push(
        t.variableDeclaration('const', [
          t.variableDeclarator(textId, t.callExpression(t.identifier('textAt'), [markerId])),
        ]),
      )
    } else {
      stmts.push(
        t.variableDeclaration('const', [
          t.variableDeclarator(
            textId,
            t.callExpression(t.memberExpression(t.identifier('document'), t.identifier('createTextNode')), [
              t.stringLiteral(''),
            ]),
          ),
        ]),
        t.expressionStatement(t.callExpression(t.memberExpression(markerId, t.identifier('replaceWith')), [textId])),
      )
    }
    if (content) {
      stmts.push(t.expressionStatement(contentCall(textId, slot.expr as Expression, ctx)))
    } else if (ctx.oneShotProps) {
      stmts.push(emitTextWrite(textId, slot.expr as Expression, slot.index, ctx))
    } else {
      const helperName = canUseScalarTextHelper(slot.expr as Expression) ? 'reactiveTextValue' : 'reactiveText'
      ctx.importsNeeded.add(helperName)
      stmts.push(
        t.expressionStatement(
          t.callExpression(t.identifier(helperName), [
            textId,
            t.identifier(ctx.names.disposer),
            ctx.reactiveRoot,
            pathOrGetter!.value,
          ]),
        ),
      )
    }
    return
  }
  if (slot.kind === 'event') {
    const attrName: string = slot.payload.attrName
    const eventType = normalizeEventAttrName(attrName)
    const fnId = t.identifier('h' + slot.index)
    // Auto-bind method references: `event={this.method}` → `e => this.method(e)`
    // so `this` inside the method body resolves to the component, not the DOM
    // node. Arrow-bound handlers and bare function expressions pass through.
    let handlerExpr: Expression = slot.expr as Expression
    const isDirectPropHandler = ctx.oneShotProps && (isPropsMember(handlerExpr) || isOneShotPropLocal(handlerExpr, ctx))
    const reconciles = !!ctx.web && !!ctx._inputValueExprByEventSlot?.has(slot.index)
    const needsCurrentTarget = reconciles || (isDirectPropHandler ? false : eventHandlerNeedsCurrentTarget(handlerExpr))
    const reconcileExpr = ctx._inputValueExprByEventSlot?.get(slot.index)
    if (t.isMemberExpression(handlerExpr) && t.isThisExpression(handlerExpr.object) && !handlerExpr.computed) {
      const ev = t.identifier('e')
      handlerExpr = t.arrowFunctionExpression([ev], t.callExpression(handlerExpr, [ev]))
    } else if (ctx.web && !ctx.oneShotProps && handlerMayChange(handlerExpr, ctx)) {
      // An expression gives another function when what it read changes
      // (`store.on ? save : cancel`), so it is read again then, like any
      // other expression of the template.
      ctx.importsNeeded.add('reactiveHandler')
      const read = t.callExpression(t.identifier('reactiveHandler'), [
        t.identifier(ctx.names.disposer),
        ctx.reactiveRoot,
        expressionToPathOrGetter(slot.expr, ctx).value,
      ])
      if (reconcileExpr) {
        const held = t.identifier('__hr' + slot.index)
        stmts.push(t.variableDeclaration('const', [t.variableDeclarator(held, read)]))
        handlerExpr = t.cloneNode(held)
      } else handlerExpr = read
    }
    // The element the handler is on. A browser build takes it from the event,
    // so the handler stays valid when a list shares it between its rows.
    const bound = (): Expression =>
      ctx.web ? t.memberExpression(t.identifier('e'), t.identifier('currentTarget')) : t.identifier('evt' + slot.index)
    if (reconcileExpr && ctx.web) {
      const ev = t.identifier('e')
      ctx.importsNeeded.add('syncValue')
      handlerExpr = t.arrowFunctionExpression(
        [ev],
        t.blockStatement([
          t.expressionStatement(callHandler(handlerExpr, ev)),
          t.expressionStatement(
            t.callExpression(t.identifier('syncValue'), [
              bound(),
              substituteBindings(reconcileExpr, ctx.bindings) as Expression,
            ]),
          ),
        ]),
      )
    } else if (reconcileExpr) {
      const ev = t.identifier('e')
      const valueId = t.identifier('__v')
      const stringId = t.identifier('__s')
      handlerExpr = t.arrowFunctionExpression(
        [ev],
        t.blockStatement([
          t.expressionStatement(t.callExpression(handlerExpr, [ev])),
          t.variableDeclaration('const', [
            t.variableDeclarator(valueId, substituteBindings(reconcileExpr, ctx.bindings) as Expression),
          ]),
          t.ifStatement(
            t.binaryExpression('!==', valueId, t.identifier('undefined')),
            t.blockStatement([
              t.variableDeclaration('const', [
                t.variableDeclarator(
                  stringId,
                  t.conditionalExpression(
                    t.binaryExpression('==', valueId, t.nullLiteral()),
                    t.stringLiteral(''),
                    t.callExpression(t.identifier('String'), [valueId]),
                  ),
                ),
              ]),
              t.ifStatement(
                t.binaryExpression('!==', t.memberExpression(bound(), t.identifier('value')), stringId),
                t.blockStatement([
                  t.expressionStatement(
                    t.assignmentExpression('=', t.memberExpression(bound(), t.identifier('value')), stringId),
                  ),
                ]),
              ),
            ]),
          ),
        ]),
      )
    }
    const inlineHandler = isDirectPropHandler && !reconcileExpr ? handlerExpr : null
    if (!inlineHandler) stmts.push(t.variableDeclaration('const', [t.variableDeclarator(fnId, handlerExpr)]))
    // Listener installation is deferred: compileJsxToBlock groups event slots
    // by eventType after the slot-emit loop and emits a SINGLE
    // `delegateEvent(root, type, handlers, d)` call per (root, type) pair.
    // Record this slot so the grouper can pick it up.
    if (!ctx._pendingEvents) ctx._pendingEvents = []
    ctx._pendingEvents.push({
      eventType,
      slotIndex: slot.index,
      needsCurrentTarget,
      handler: inlineHandler ?? undefined,
    })
    return
  }
  if (slot.kind === 'html') {
    // `dangerouslySetInnerHTML={expr}` — reactive innerHTML assignment.
    // Matches the React API name; implementation is a thin `el.innerHTML = v`
    // on change, so app code using rich-text editors (e.g. Quill) can hand
    // Gea the rendered HTML string and have it mounted into a node.
    const elId = t.identifier('el' + slot.index)
    const pathOrGetter = expressionToPathOrGetter(slot.expr, ctx)
    ctx.importsNeeded.add('reactiveHtml')
    stmts.push(
      t.expressionStatement(
        t.callExpression(t.identifier('reactiveHtml'), [
          elId,
          t.identifier(ctx.names.disposer),
          ctx.reactiveRoot,
          pathOrGetter.value,
        ]),
      ),
    )
    return
  }
  if (
    slot.kind === 'attr' ||
    slot.kind === 'bool' ||
    slot.kind === 'class' ||
    slot.kind === 'style' ||
    slot.kind === 'value'
  ) {
    const elId = t.identifier('el' + slot.index)
    const pathOrGetter = expressionToPathOrGetter(slot.expr, ctx)
    const attrName: string = slot.payload?.attrName ?? ''

    if (slot.kind === 'attr') {
      if (ctx.oneShotProps) {
        stmts.push(...emitAttrWrite(elId, attrName, slot.expr as Expression, slot.index, ctx))
      } else {
        ctx.importsNeeded.add('reactiveAttr')
        stmts.push(
          t.expressionStatement(
            t.callExpression(t.identifier('reactiveAttr'), [
              elId,
              t.identifier(ctx.names.disposer),
              ctx.reactiveRoot,
              t.stringLiteral(attrName),
              pathOrGetter.value,
            ]),
          ),
        )
      }
    } else if (slot.kind === 'bool') {
      const isVisible = attrName === 'visible'
      const target = isVisible ? 'display' : attrName
      // The state of a form control is its property. The attribute alone
      // stops deciding it once the control has been used.
      const state = !!ctx.web && STATE_PROPERTIES.has(attrName)
      const helperName = isVisible ? 'reactiveBool' : state ? 'reactiveState' : 'reactiveBoolAttr'
      ctx.importsNeeded.add(helperName)
      const args = [
        elId,
        t.identifier(ctx.names.disposer),
        ctx.reactiveRoot,
        t.stringLiteral(target),
        pathOrGetter.value,
      ]
      if (isVisible) args.push(t.stringLiteral('visible'))
      stmts.push(t.expressionStatement(t.callExpression(t.identifier(helperName), args)))
    } else if (slot.kind === 'class') {
      const helperName = isStringClassExpression(slot.expr as Expression) ? 'reactiveClassName' : 'reactiveClass'
      ctx.importsNeeded.add(helperName)
      stmts.push(
        t.expressionStatement(
          t.callExpression(t.identifier(helperName), [
            elId,
            t.identifier(ctx.names.disposer),
            ctx.reactiveRoot,
            pathOrGetter.value,
          ]),
        ),
      )
    } else if (slot.kind === 'style') {
      // Static-key style object (e.g. a moving sprite's `{ left, top, backgroundColor }`):
      // bind each property on its own typed channel via reactiveStyleProp instead of the
      // generic reactiveStyle. That avoids a boxed prev/next record allocation + runtime
      // kebab-casing on every update, and tracks per-property (only the property that
      // actually changed re-applies). Falls back to reactiveStyle for dynamic/spread style.
      const styleExpr = slot.expr as Expression
      const styleProps =
        t.isObjectExpression(styleExpr) && (styleExpr as any).properties.length > 0
          ? ((styleExpr as any).properties as any[])
          : null
      const allStaticKeys =
        styleProps !== null &&
        styleProps.every(
          (p) => t.isObjectProperty(p) && !p.computed && (t.isIdentifier(p.key) || t.isStringLiteral(p.key)),
        )
      // Custom properties (`--*`) are case-sensitive: keep them as written.
      const kebab = (p: any): string => {
        const keyName = String(t.isIdentifier(p.key) ? p.key.name : p.key.value)
        return keyName.startsWith('--') ? keyName : keyName.replace(/[A-Z]/g, (m) => '-' + m.toLowerCase())
      }
      // Two properties that write the same declaration (`margin` and
      // `marginTop`) depend on their order, which separate bindings lose.
      const separate = allStaticKeys && !(ctx.web && styleKeysOverlap((styleProps as any[]).map(kebab)))
      if (separate) {
        ctx.importsNeeded.add('reactiveStyleProp')
        for (const p of styleProps as any[]) {
          const kebabKey = kebab(p)
          const valSource = expressionToPathOrGetter(p.value as Expression, ctx)
          stmts.push(
            t.expressionStatement(
              t.callExpression(t.identifier('reactiveStyleProp'), [
                elId,
                t.identifier(ctx.names.disposer),
                ctx.reactiveRoot,
                t.stringLiteral(kebabKey),
                valSource.value,
              ]),
            ),
          )
        }
      } else {
        ctx.importsNeeded.add('reactiveStyle')
        stmts.push(
          t.expressionStatement(
            t.callExpression(t.identifier('reactiveStyle'), [
              elId,
              t.identifier(ctx.names.disposer),
              ctx.reactiveRoot,
              pathOrGetter.value,
            ]),
          ),
        )
      }
    } else if (slot.kind === 'value') {
      // The value of a <select> depends on the options it holds.
      const helperName = ctx.web && slot.payload?.tag === 'select' ? 'reactiveSelectValue' : 'reactiveValueRead'
      ctx.importsNeeded.add(helperName)
      stmts.push(
        t.expressionStatement(
          t.callExpression(t.identifier(helperName), [
            elId,
            t.identifier(ctx.names.disposer),
            ctx.reactiveRoot,
            pathOrGetter.value,
          ]),
        ),
      )
    }
    return
  }
  if (slot.kind === 'spread') {
    emitSpreadSlot(slot, stmts, ctx)
    return
  }
  if (slot.kind === 'ref') {
    // `ref={this.foo}` → assign the element to `this.foo` after clone. The JSX
    // expression is a member chain (e.g. `this.inputEl`); compile-time we emit
    // the assignment with the substituted LHS.
    const elId = t.identifier('el' + slot.index)
    const target = substituteBindings(slot.expr, ctx.bindings)
    if (t.isMemberExpression(target) || t.isIdentifier(target)) {
      stmts.push(t.expressionStatement(t.assignmentExpression('=', target as any, elId)))
      // A branch or a row that goes away takes its element with it: the ref
      // holds nothing then, unless another element took it meanwhile.
      if (ctx.web && !ctx.oneShotProps) {
        stmts.push(
          t.expressionStatement(
            t.callExpression(t.memberExpression(t.identifier(ctx.names.disposer), t.identifier('add')), [
              t.arrowFunctionExpression(
                [],
                t.blockStatement([
                  t.ifStatement(
                    t.binaryExpression('===', t.cloneNode(target as any, true), t.cloneNode(elId)),
                    t.expressionStatement(
                      t.assignmentExpression('=', t.cloneNode(target as any, true), t.nullLiteral()),
                    ),
                  ),
                ]),
              ),
            ]),
          ),
        )
      }
    }
    return
  }
  if (slot.kind === 'mount') {
    emitMountSlot(slot, stmts, ctx)
    return
  }
  if (slot.kind === 'direct-fn') {
    emitDirectFnSlot(slot, stmts, ctx)
    return
  }
  if (slot.kind === 'conditional') {
    emitConditionalSlot(slot, stmts, ctx)
    return
  }
  if (slot.kind === 'keyed-list') {
    emitKeyedListSlot(slot, stmts, ctx)
    return
  }
  throw new Error(`emit: unsupported slot kind '${slot.kind}'`)
}

/**
 * `{...obj}` on an element: `reactiveSpread(el, d, root, skip, () => [...sources])`,
 * or a one-shot `spreadAttrs(el, skip, [...sources])` in a direct function
 * component, whose props never change.
 */
function emitSpreadSlot(slot: Slot, stmts: Statement[], ctx: EmitContext): void {
  const elId = t.identifier('el' + slot.index)
  const sources = slot.expr as Expression
  // Attributes written before a spread bind `this.method` handlers the way an
  // event attribute does, so `this` is the component when they run.
  if (t.isArrayExpression(sources)) {
    for (const i of slot.payload.explicit as number[]) {
      const group = sources.elements[i]
      if (!t.isObjectExpression(group)) continue
      for (const prop of group.properties) {
        if (!t.isObjectProperty(prop) || !isThisMethod(prop.value)) continue
        const name = t.isIdentifier(prop.key) ? prop.key.name : t.isStringLiteral(prop.key) ? prop.key.value : ''
        if (classifyAttrKind(name) !== 'event') continue
        const ev = t.identifier('e')
        prop.value = t.arrowFunctionExpression([ev], t.callExpression(prop.value as Expression, [ev]))
      }
    }
  }
  const skipNames = slot.payload.skip as string[]
  const skip = skipNames.length > 0 ? t.arrayExpression(skipNames.map((n) => t.stringLiteral(n))) : t.nullLiteral()
  if (ctx.oneShotProps) {
    ctx.importsNeeded.add('spreadAttrs')
    stmts.push(t.expressionStatement(t.callExpression(t.identifier('spreadAttrs'), [elId, skip, sources])))
    return
  }
  const pathOrGetter = expressionToPathOrGetter(sources, ctx)
  ctx.importsNeeded.add('reactiveSpread')
  stmts.push(
    t.expressionStatement(
      t.callExpression(t.identifier('reactiveSpread'), [
        elId,
        t.identifier(ctx.names.disposer),
        ctx.reactiveRoot,
        skip,
        pathOrGetter.value,
      ]),
    ),
  )
}

/** `handler(event)`: what the handler does, where it is one expression over an event of the same name. */
function callHandler(handler: Expression, event: t.Identifier): Expression {
  if (
    t.isArrowFunctionExpression(handler) &&
    !handler.async &&
    !t.isBlockStatement(handler.body) &&
    handler.params.length === 1 &&
    t.isIdentifier(handler.params[0], { name: event.name })
  )
    return handler.body
  return t.callExpression(handler, [event])
}

/**
 * Whether a handler is an expression that can give another function later:
 * anything but a function written in place and a plain name, once the names
 * the template declares are replaced by what they stand for.
 */
function handlerMayChange(expr: Expression, ctx: EmitContext): boolean {
  const resolved = substituteBindings(expr, ctx.bindings) as Expression
  if (t.isArrowFunctionExpression(resolved) || t.isFunctionExpression(resolved)) return false
  if (t.isIdentifier(resolved)) return false
  if (isThisMethod(resolved)) return false
  return true
}

function isThisMethod(expr: any): boolean {
  return t.isMemberExpression(expr) && t.isThisExpression(expr.object) && !expr.computed
}

function canUseScalarTextHelper(expr: Expression): boolean {
  if (containsJsx(expr)) return false
  if (isChildrenExpression(expr)) return false
  // Any prop can carry a DOM node (`<Layout header={<Title />} />`), so prop
  // reads need reactiveText's node insertion, not a String() text write.
  if (isPropsRead(expr)) return false
  if (
    t.isIdentifier(expr) ||
    t.isMemberExpression(expr) ||
    t.isStringLiteral(expr) ||
    t.isNumericLiteral(expr) ||
    t.isBooleanLiteral(expr) ||
    t.isNullLiteral(expr) ||
    t.isTemplateLiteral(expr)
  ) {
    return true
  }
  // Binary operators always yield a primitive, even when an operand is a prop.
  if (t.isBinaryExpression(expr)) return true
  if (t.isLogicalExpression(expr)) {
    return canUseScalarTextHelper(expr.left as Expression) && canUseScalarTextHelper(expr.right as Expression)
  }
  if (t.isConditionalExpression(expr)) {
    return canUseScalarTextHelper(expr.consequent as Expression) && canUseScalarTextHelper(expr.alternate as Expression)
  }
  if (t.isUnaryExpression(expr)) return true
  if (t.isTSAsExpression(expr) || t.isTSTypeAssertion(expr) || t.isTSNonNullExpression(expr)) {
    return canUseScalarTextHelper(expr.expression as Expression)
  }
  return false
}

function isChildrenExpression(expr: Expression): boolean {
  if (t.isIdentifier(expr, { name: 'children' })) return true
  if (t.isMemberExpression(expr) && !expr.computed && t.isIdentifier(expr.property, { name: 'children' })) {
    return true
  }
  if (t.isTSAsExpression(expr) || t.isTSTypeAssertion(expr) || t.isTSNonNullExpression(expr)) {
    return isChildrenExpression(expr.expression as Expression)
  }
  return false
}

/** `this.props.x…` in class components, `props.x…` in function components (param is always renamed to `props`). */
function isPropsRead(expr: Expression): boolean {
  if (t.isTSAsExpression(expr) || t.isTSTypeAssertion(expr) || t.isTSNonNullExpression(expr)) {
    return isPropsRead(expr.expression as Expression)
  }
  let node: Expression = expr
  while (t.isMemberExpression(node)) {
    if (t.isThisExpression(node.object) && !node.computed && t.isIdentifier(node.property, { name: 'props' })) {
      return true
    }
    node = node.object as Expression
  }
  return t.isIdentifier(node, { name: 'props' })
}

function isStringClassExpression(expr: Expression): boolean {
  if (t.isStringLiteral(expr) || t.isTemplateLiteral(expr)) return true
  if (t.isConditionalExpression(expr)) {
    return (
      isStringClassExpression(expr.consequent as Expression) && isStringClassExpression(expr.alternate as Expression)
    )
  }
  if (t.isBinaryExpression(expr, { operator: '+' })) {
    return isStringClassExpression(expr.left as Expression) || isStringClassExpression(expr.right as Expression)
  }
  return false
}

function emitTextWrite(textId: Expression, expr: Expression, slotIndex: number, ctx: EmitContext): Statement {
  if (isOneShotStringPropLocal(expr, ctx)) {
    return t.expressionStatement(
      t.assignmentExpression('=', t.memberExpression(textId, t.identifier('nodeValue')), expr),
    )
  }
  const value = t.identifier('__v' + slotIndex)
  if (ctx.web) return t.blockStatement(textWrite(textId, expr, true, value.name))
  return t.blockStatement([
    t.variableDeclaration('const', [t.variableDeclarator(value, expr)]),
    t.expressionStatement(
      t.assignmentExpression('=', t.memberExpression(textId, t.identifier('nodeValue')), plainText(t.cloneNode(value))),
    ),
  ])
}

function emitAttrWrite(
  elId: Expression,
  attrName: string,
  expr: Expression,
  slotIndex: number,
  ctx: EmitContext,
): Statement[] {
  if (isOneShotStringPropLocal(expr, ctx)) {
    const attrTarget =
      attrName === 'id'
        ? t.memberExpression(elId, t.identifier('id'))
        : t.memberExpression(elId, t.identifier('setAttribute'))
    if (attrName === 'id') return [t.expressionStatement(t.assignmentExpression('=', attrTarget, expr))]
    return [t.expressionStatement(t.callExpression(attrTarget, [t.stringLiteral(attrName), expr]))]
  }
  const value = t.identifier('__v' + slotIndex)
  if (ctx.web) return attrWrite(elId, attrName, expr, value.name)
  return [
    t.variableDeclaration('const', [t.variableDeclarator(value, expr)]),
    t.ifStatement(
      t.binaryExpression('==', t.cloneNode(value), t.nullLiteral()),
      t.expressionStatement(
        t.callExpression(t.memberExpression(elId, t.identifier('removeAttribute')), [t.stringLiteral(attrName)]),
      ),
      t.expressionStatement(
        t.callExpression(t.memberExpression(elId, t.identifier('setAttribute')), [
          t.stringLiteral(attrName),
          t.callExpression(t.identifier('String'), [t.cloneNode(value)]),
        ]),
      ),
    ),
  ]
}

function emitDirectFnSlot(slot: Slot, stmts: Statement[], ctx: EmitContext): void {
  const nodeId = t.identifier('__n' + slot.index)
  const positional = ctx.directFnComponentParams?.get(slot.payload.tag)
  const needsDisposer = ctx.directFnNoDisposer?.has(slot.payload.tag) !== true
  const disposerArg = needsDisposer ? [t.identifier(ctx.names.disposer)] : []
  const args = positional
    ? buildDirectPropsArgs(slot.payload.attrs, positional.props, ctx).concat(disposerArg)
    : [buildDirectPropsObject(slot.payload.attrs, ctx), ...disposerArg]
  const callee =
    args.length === 0 ? (ctx.directFnFactoryAliases?.get(slot.payload.tag) ?? slot.payload.tag) : slot.payload.tag
  const appendOnly = slot.payload.appendOnly
  if (ctx.web) {
    // The components of a parent that holds nothing else come in together.
    const target = t.identifier((appendOnly ? 'parent' : 'anchor') + (appendOnly ? appendOnly.groupId : slot.index))
    const node = t.callExpression(t.identifier(callee), args)
    const groups = (ctx._appendGroups ??= new Map())
    const group = appendOnly?.position && groups.get(appendOnly.element)
    if (group) group.arguments.push(node)
    else {
      const call = t.callExpression(t.memberExpression(target, t.identifier(appendOnly ? 'append' : 'replaceWith')), [
        node,
      ])
      if (appendOnly) groups.set(appendOnly.element, call)
      stmts.push(t.expressionStatement(call))
    }
    if (appendOnly && appendOnly.position === appendOnly.total - 1) groups.delete(appendOnly.element)
    emitDirectFnEventInstalls(slot, t.identifier('root'), stmts, ctx)
    return
  }
  if (appendOnly) {
    const parentId = t.identifier('parent' + appendOnly.groupId)
    const fragId = t.identifier('__f' + appendOnly.groupId)
    if (appendOnly.total > 1 && appendOnly.position === 0) {
      stmts.push(
        t.variableDeclaration('const', [
          t.variableDeclarator(
            fragId,
            t.callExpression(t.memberExpression(t.identifier('document'), t.identifier('createDocumentFragment')), []),
          ),
        ]),
      )
    }
    stmts.push(
      t.variableDeclaration('const', [t.variableDeclarator(nodeId, t.callExpression(t.identifier(callee), args))]),
      t.expressionStatement(
        t.callExpression(t.memberExpression(appendOnly.total > 1 ? fragId : parentId, t.identifier('appendChild')), [
          nodeId,
        ]),
      ),
    )
    emitDirectFnEventInstalls(slot, nodeId, stmts, ctx)
    if (appendOnly.total > 1 && appendOnly.position === appendOnly.total - 1) {
      stmts.push(
        t.expressionStatement(t.callExpression(t.memberExpression(parentId, t.identifier('appendChild')), [fragId])),
      )
    }
    return
  }
  const anchorId = t.identifier('anchor' + slot.index)
  stmts.push(
    t.variableDeclaration('const', [t.variableDeclarator(nodeId, t.callExpression(t.identifier(callee), args))]),
    t.expressionStatement(t.callExpression(t.memberExpression(anchorId, t.identifier('replaceWith')), [nodeId])),
  )
  emitDirectFnEventInstalls(slot, nodeId, stmts, ctx)
}

function emitDirectFnEventInstalls(slot: Slot, root: Expression, stmts: Statement[], ctx: EmitContext): void {
  const events = ctx.directFnEventTypes?.get(slot.payload.tag)
  if (!events) return
  for (const eventType of events.eventTypes) emitEventInstall(root, eventType, false, stmts, ctx)
  for (const eventType of events.fastEventTypes) emitEventInstall(root, eventType, true, stmts, ctx)
}

function buildDirectPropsArgs(attrs: any[], propNames: string[], ctx: EmitContext): Expression[] {
  const values = new Map<string, Expression>()
  for (const attr of attrs) {
    if (!t.isJSXAttribute(attr)) continue
    const name = getAttrName(attr)
    if (!name || name === 'key') continue
    values.set(name, getDirectAttrValue(attr, ctx) ?? t.unaryExpression('void', t.numericLiteral(0), true))
  }
  appendStaticChildrenValue(values, attrs)
  return propNames.map((name) => values.get(name) ?? t.unaryExpression('void', t.numericLiteral(0), true))
}

function buildDirectPropsObject(attrs: any[], ctx: EmitContext): Expression {
  const properties: any[] = []
  const values = new Map<string, Expression>()
  for (const attr of attrs) {
    if (!t.isJSXAttribute(attr)) continue
    const name = getAttrName(attr)
    if (!name) continue
    if (name === 'key') continue
    const value = getDirectAttrValue(attr, ctx)
    if (!value) continue
    values.set(name, value)
  }
  appendStaticChildrenValue(values, attrs)
  for (const [name, value] of values) {
    properties.push(buildDirectObjectProperty(name, value))
  }
  return t.objectExpression(properties)
}

function appendStaticChildrenValue(values: Map<string, Expression>, attrs: any[]): void {
  if (values.has('children')) return
  const firstAttr = attrs.find((attr) => t.isJSXAttribute(attr))
  const children = firstAttr?.extra?.geaStaticChildren
  if (typeof children === 'string') values.set('children', t.stringLiteral(children))
}

function buildDirectObjectProperty(name: string, value: Expression): any {
  const isValidIdent = /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(name)
  const keyNode = isValidIdent ? t.identifier(name) : t.stringLiteral(name)
  return t.objectProperty(keyNode, value)
}

function getAttrName(attr: any): string | null {
  if (t.isJSXIdentifier(attr.name)) return attr.name.name
  if (t.isJSXNamespacedName(attr.name)) return `${attr.name.namespace.name}:${attr.name.name.name}`
  return null
}

function getDirectAttrValue(attr: any, ctx: EmitContext): Expression | null {
  if (!attr.value) return t.booleanLiteral(true)
  if (t.isStringLiteral(attr.value)) return t.stringLiteral(attr.value.value)
  if (t.isJSXExpressionContainer(attr.value))
    return substituteBindings(attr.value.expression, ctx.bindings) as Expression
  return null
}

function isPropsMember(expr: Expression): boolean {
  return (
    t.isMemberExpression(expr) &&
    t.isIdentifier(expr.object, { name: 'props' }) &&
    !expr.computed &&
    t.isIdentifier(expr.property)
  )
}

function isOneShotPropLocal(expr: Expression, ctx: EmitContext): boolean {
  return t.isIdentifier(expr) && ctx.oneShotPropLocals?.has(expr.name) === true
}

function isOneShotStringPropLocal(expr: Expression, ctx: EmitContext): boolean {
  return t.isIdentifier(expr) && ctx.oneShotStringPropLocals?.has(expr.name) === true
}
