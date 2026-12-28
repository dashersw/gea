import type { BlockStatement, Expression, Statement } from '@babel/types'

import { t } from '../../utils/babel-interop.ts'

import { emitWalkExpr } from '../utils/dom-walk.ts'
import type { EmitContext } from './emit-context.ts'
import { emitEventInstall } from './emit-event-install.ts'
import { emitSlot } from './emit-slot.ts'
import {
  buildTemplateClone,
  canShareTemplateParser,
  emitTemplateDecl,
  templateWrapper,
  type CachedTemplate,
} from './template-decl.ts'
import { placeSlots } from './template-positions.ts'
import { normalizeEventAttrName, walkJsxToTemplate, type Slot, type TemplateSpec } from '../generator.ts'
import { templateSpecToIr } from '../ir.ts'

export function compileJsxToBlock(jsxRoot: any, ctx: EmitContext): BlockStatement {
  return compileJsxToBlockWithSlots(jsxRoot, ctx).block
}

export function compileJsxToBlockWithSlots(
  jsxRoot: any,
  ctx: EmitContext,
): {
  block: BlockStatement
  slots: Slot[]
  clickInstalls?: Set<Statement>
  template?: CachedTemplate & { declaration: Statement }
} {
  // Wrap the JSX root in a `<span style="display:contents">` when it would
  // produce a non-singular cloneable root:
  //   - JSXFragment with multiple top-level children — first would be lost
  //   - html starting with `<!--` (only a mount/conditional anchor) — comment
  //     isn't an Element
  //   - html not starting with `<` (bare text) — can't clone
  // We always wrap fragments since detecting "multiple top-level elements" in
  // the flat html string is lossy once we've emitted.
  const spec = walkJsxToTemplate(jsxRoot, {
    emitEventDataAttr: false,
    directFnComponents: ctx.directFnComponents,
    bindings: ctx.bindings,
    web: ctx.web,
  })
  const isFragment = t.isJSXFragment(jsxRoot)
  // Two kinds of wrap:
  //  (a) Single non-element root (just `<!--0-->`): walks were relative to the
  //      missing element; after wrap they need +[0] to descend into the span.
  //  (b) Fragment root: walks are ALREADY relative to the fragment's children,
  //      which become the span's children. No shift needed.
  const wrapped = isFragment || !spec.html.startsWith('<') || spec.html.startsWith('<!--')
  if (wrapped) {
    spec.html = '<span style="display:contents">' + spec.html + '</span>'
    if (!isFragment) for (const slot of spec.slots) slot.walk = [0, ...slot.walk]
  }
  if (spec.probe !== undefined) {
    const probe = wrapped ? '<span style="display:contents">' + spec.probe + '</span>' : spec.probe
    placeSlots(spec, probe, templateWrapper(spec.html), wrapped, jsxRoot)
  }
  if (ctx.irTemplates && ctx.currentIrComponent && ctx.currentIrRuntimeBase) {
    ctx.irTemplates.push({
      component: ctx.currentIrComponent,
      runtimeBase: ctx.currentIrRuntimeBase,
      template: templateSpecToIr(spec, ctx.bindings),
    })
  }
  const tplName = '_tpl' + ctx.tplCounter++
  const sharedParser = !ctx.embedded && canShareTemplateParser(spec.html)
  if (sharedParser) ctx.importsNeeded.add('parseTemplateRoot')
  const declarations = emitTemplateDecl(spec.html, tplName, sharedParser)
  ctx.templateDecls.push(...declarations)
  const { expression, template } = buildTemplateClone(tplName, spec.html, sharedParser)
  const stmts: Statement[] = [t.variableDeclaration('const', [t.variableDeclarator(t.identifier('root'), expression)])]
  // ── Phase 1: hoist ALL walk captures (anchor/marker/el/evt vars) ──
  // This must happen BEFORE any slot action runs because slot actions (keyedList,
  // conditional, mount) mutate the parent's childNodes list and would shift
  // literal-index walks for subsequent slots.
  const walkCache = new Map<string, string>()
  // A row is written again from its walks: they stay whole there.
  const short = !!ctx.web && (!ctx._inKeyedListRow || !!ctx.oneShotProps)
  for (const slot of spec.slots) emitWalkCapture(slot, stmts, false, walkCache, short)
  // Start each compileJsxToBlock with a fresh pending-events bucket so
  // nested templates don't leak events into the parent's delegateEvent calls.
  const savedPending = ctx._pendingEvents
  const savedInputValueExprByEventSlot = ctx._inputValueExprByEventSlot
  const savedDocumentClickDelegateInstalled = ctx._documentClickDelegateInstalled
  ctx._pendingEvents = []
  ctx._inputValueExprByEventSlot = findInputValueReconciliations(spec)
  ctx._documentClickDelegateInstalled = false
  // ── Phase 2: emit slot wiring using hoisted captures ──
  // The value of a <select> is applied after everything inside it: which
  // option it selects depends on the options there are.
  const held: Slot[] = []
  const inside = (outer: number[], inner: number[]) => outer.every((step, i) => inner[i] === step)
  for (const slot of spec.slots) {
    while (held.length && !inside(held[held.length - 1].walk, slot.walk)) emitSlot(held.pop()!, stmts, ctx)
    if (ctx.web && slot.kind === 'value' && slot.payload?.tag === 'select') held.push(slot)
    else emitSlot(slot, stmts, ctx)
  }
  while (held.length) emitSlot(held.pop()!, stmts, ctx)
  // Phase 3: write delegated handlers directly onto the DOM nodes.
  // Keyed lists install each event type once outside the row factory.
  let clickInstalls: Set<Statement> | undefined
  const events = ctx._pendingEvents
  ctx._pendingEvents = []
  ctx._inputValueExprByEventSlot = savedInputValueExprByEventSlot
  if (events.length > 0) {
    const groups = new Map<string, typeof events>()
    for (const e of events) {
      const arr = groups.get(e.eventType)
      if (arr) arr.push(e)
      else groups.set(e.eventType, [e])
    }
    for (const [eventType, eventSlots] of groups) {
      const simpleClick = eventType === 'click' && eventSlots.every((event) => !event.needsCurrentTarget)
      if (ctx._inKeyedListRow || !ctx.embedded) {
        if (ctx._inKeyedListRow) {
          const types = simpleClick ? ctx._rowFastEventTypes : ctx._rowEventTypes
          types!.add(eventType)
        } else {
          emitEventInstall(t.identifier('root'), eventType, simpleClick, stmts, ctx)
        }
        for (const event of eventSlots) {
          const key = simpleClick ? '__gc' : (event.needsCurrentTarget ? '__onct_' : '__on_') + eventType
          const computed = !t.isValidIdentifier(key)
          const handler = event.handler ? t.cloneNode(event.handler) : t.identifier('h' + event.slotIndex)
          const install = t.expressionStatement(
            t.assignmentExpression(
              '=',
              t.memberExpression(
                t.identifier('evt' + event.slotIndex),
                computed ? t.stringLiteral(key) : t.identifier(key),
                computed,
              ),
              handler,
            ),
          )
          stmts.push(install)
          if (ctx._inKeyedListRow && simpleClick) {
            clickInstalls ??= new Set()
            clickInstalls.add(install)
          }
        }
      } else {
        const helperName = simpleClick ? 'delegateClick' : 'delegateEvent'
        const pairs = eventSlots.map((event) => {
          const handler = event.handler ? t.cloneNode(event.handler) : t.identifier('h' + event.slotIndex)
          const pair: Expression[] = [t.identifier('evt' + event.slotIndex), handler]
          if (!event.needsCurrentTarget) pair.push(t.booleanLiteral(false))
          return t.arrayExpression(pair)
        })
        ctx.importsNeeded.add(helperName)
        const args =
          helperName === 'delegateClick'
            ? [t.identifier('root'), t.arrayExpression(pairs)]
            : [
                t.identifier('root'),
                t.stringLiteral(eventType),
                t.arrayExpression(pairs),
                t.identifier(ctx.names.disposer),
              ]
        stmts.push(t.expressionStatement(t.callExpression(t.identifier(helperName), args)))
        if (helperName === 'delegateClick') ctx._documentClickDelegateInstalled = true
      }
    }
  }
  ctx._pendingEvents = savedPending
  ctx._documentClickDelegateInstalled = savedDocumentClickDelegateInstalled
  stmts.push(t.returnStatement(t.identifier('root')))
  const block = t.blockStatement(stmts)
  // A row is tidied when the list is done with it.
  if (short) tidyBlock(block)
  return {
    block,
    slots: spec.slots,
    clickInstalls,
    template: template && { ...template, declaration: declarations[0] },
  }
}

export function findInputValueReconciliations(spec: TemplateSpec): Map<number, any> {
  const valueExprByWalk = new Map<string, any>()
  for (const slot of spec.slots) {
    if (slot.kind === 'value') valueExprByWalk.set(JSON.stringify(slot.walk), slot.expr)
  }
  const out = new Map<number, any>()
  if (valueExprByWalk.size === 0) return out
  for (const slot of spec.slots) {
    if (slot.kind !== 'event') continue
    if (normalizeEventAttrName(slot.payload.attrName) !== 'input') continue
    const valueExpr = valueExprByWalk.get(JSON.stringify(slot.walk))
    if (valueExpr) out.set(slot.index, valueExpr)
  }
  return out
}

/**
 * Emit JUST the DOM-walk variable for a slot — no action wiring. Called in a
 * first pass so every walk is captured before subsequent slots mutate the DOM.
 * The variable name matches what emitSlot expects later.
 */
export function emitWalkCapture(
  slot: Slot,
  stmts: Statement[],
  skipEventWalks = false,
  walkCache?: Map<string, string>,
  /** Start from the nearest node that is captured already. */
  short = false,
): void {
  // Skip event-walk decls when the container-scoped dispatcher is active —
  // nothing reads `evtN` if per-row `el.__on_type = handler` writes are
  // eliminated. DCE would prune them later but it's cleaner to not emit in
  // the first place.
  if (skipEventWalks && slot.kind === 'event') return
  let name: string
  if (slot.kind === 'text') name = 'marker' + slot.index
  else if (slot.kind === 'event') name = 'evt' + slot.index
  else if (
    slot.kind === 'attr' ||
    slot.kind === 'bool' ||
    slot.kind === 'class' ||
    slot.kind === 'style' ||
    slot.kind === 'value' ||
    slot.kind === 'ref' ||
    slot.kind === 'html' ||
    slot.kind === 'spread'
  )
    name = 'el' + slot.index
  else if (slot.kind === 'direct-fn' && slot.payload?.appendOnly) {
    if (slot.payload.appendOnly.position !== 0) return
    name = 'parent' + slot.payload.appendOnly.groupId
    const key = walkCacheKey(slot.payload.appendOnly.parentWalk, slot.payload.appendOnly.parentWalkKinds)
    const existing = walkCache?.get(key)
    if (existing) {
      emitWalkAlias(name, existing, stmts)
      return
    }
    stmts.push(
      t.variableDeclaration('const', [
        t.variableDeclarator(
          t.identifier(name),
          walkFrom(slot.payload.appendOnly.parentWalk, slot.payload.appendOnly.parentWalkKinds, short, walkCache),
        ),
      ]),
    )
    walkCache?.set(key, name)
    return
  } else if (slot.kind === 'keyed-list' && slot.payload?.anchorless) name = 'parent' + slot.index
  else if (
    slot.kind === 'mount' ||
    slot.kind === 'direct-fn' ||
    slot.kind === 'conditional' ||
    slot.kind === 'keyed-list'
  )
    name = 'anchor' + slot.index
  else return
  const walk = slot.payload?.anchorless?.parentWalk ?? slot.walk
  const walkKinds = slot.payload?.anchorless?.parentWalkKinds ?? slot.walkKinds
  const key = walkCacheKey(walk, walkKinds)
  const existing = walkCache?.get(key)
  if (existing) {
    emitWalkAlias(name, existing, stmts)
    return
  }
  stmts.push(
    t.variableDeclaration('const', [
      t.variableDeclarator(t.identifier(name), walkFrom(walk, walkKinds, short, walkCache)),
    ]),
  )
  walkCache?.set(key, name)
}

// Every walk is captured before anything is put into the template, so the
// nodes stand to each other as the walks say.
function walkFrom(walk: number[], walkKinds: any, short: boolean, captured?: Map<string, string>): Expression {
  if (short && captured) {
    const at = (path: number[]): string | undefined =>
      [...captured].find(([key]) => key.startsWith(`[${JSON.stringify(path)},`))?.[1]
    const last = walk[walk.length - 1]
    const before = last > 0 ? at([...walk.slice(0, -1), last - 1]) : undefined
    if (before) return t.memberExpression(t.identifier(before), t.identifier('nextSibling'))
    for (let i = walk.length - 1; i > 0; i--) {
      const parent = at(walk.slice(0, i))
      if (parent) return emitWalkExpr(t.identifier(parent), walk.slice(i))
    }
  }
  return emitWalkExpr(t.identifier('root'), walk, walkKinds)
}

function walkCacheKey(walk: number[], walkKinds?: unknown[]): string {
  return JSON.stringify([walk, walkKinds ?? null])
}

function emitWalkAlias(name: string, existing: string, stmts: Statement[]): void {
  stmts.push(t.variableDeclaration('const', [t.variableDeclarator(t.identifier(name), t.identifier(existing))]))
}

// The emitters name every node and every handler of a template apart, so
// each can go on without knowing of the others. What is left of that in a
// finished block is taken out here: a second name for one node, and a name
// for a handler that is put on its element once.

const NODE = /^(?:el|evt|marker|anchor|parent|t)\d+$/
const HANDLER = /^h\d+$/

/** Visits each reference to `name` in `node`, with a way to put another node there. Names a property has are none. */
function references(node: t.Node, name: string, visit: (put: (to: Expression) => void, inner: boolean) => void): void {
  const walk = (parent: any, inner: boolean): void => {
    for (const key of t.VISITOR_KEYS[parent.type] ?? []) {
      if (
        key === 'property' &&
        (t.isMemberExpression(parent) || t.isOptionalMemberExpression(parent)) &&
        !parent.computed
      )
        continue
      if (key === 'key' && !parent.computed) continue
      const value = parent[key]
      const step = (child: any, put: (to: Expression) => void): void => {
        if (!child) return
        if (t.isIdentifier(child, { name })) visit(put, inner)
        else if (!t.isFunction(child)) walk(child, inner)
        // A branch has templates of its own, which name their nodes alike.
        else if (!declares(child, name)) walk(child, true)
      }
      if (Array.isArray(value)) value.forEach((child, i) => step(child, (to) => (value[i] = to)))
      else
        step(value, (to) => {
          if (t.isObjectProperty(parent)) parent.shorthand = false
          parent[key] = to
        })
    }
  }
  walk(node, false)
}

function declares(node: t.Node, name: string): boolean {
  let found = false
  t.traverseFast(node, (child) => {
    if (t.isVariableDeclarator(child) || t.isFunctionDeclaration(child) || t.isClassDeclaration(child))
      found ||= !!child.id && name in t.getBindingIdentifiers(child.id)
    if (t.isFunction(child)) found ||= child.params.some((param) => name in t.getBindingIdentifiers(param))
  })
  return found
}

function lone(stmt: Statement): { name: string; init: Expression } | null {
  if (!t.isVariableDeclaration(stmt, { kind: 'const' }) || stmt.declarations.length !== 1) return null
  const { id, init } = stmt.declarations[0]
  return t.isIdentifier(id) && init ? { name: id.name, init } : null
}

export function tidyBlock(block: BlockStatement): void {
  const body = block.body
  for (let i = 0; i < body.length; i++) {
    const found = lone(body[i])
    if (!found) continue
    const { name, init } = found
    const alias = NODE.test(name) && t.isIdentifier(init) && (NODE.test(init.name) || init.name === 'root')
    const handler = HANDLER.test(name) && (t.isArrowFunctionExpression(init) || t.isFunctionExpression(init))
    if (!alias && !handler) continue
    const uses: { put: (to: Expression) => void; inner: boolean; stmt: Statement }[] = []
    for (const stmt of body) {
      if (stmt !== body[i]) references(stmt, name, (put, inner) => uses.push({ put, inner, stmt }))
    }
    // A closure can stand where the other name is another node.
    if (uses.some((use) => use.inner)) continue
    if (handler && !(uses.length === 1 && isInstall(uses[0].stmt, name))) continue
    for (const { put } of uses) put(handler ? init : t.cloneNode(init, true))
    body.splice(i--, 1)
  }
}

/** `node.key = name` */
function isInstall(stmt: Statement, name: string): boolean {
  return (
    t.isExpressionStatement(stmt) &&
    t.isAssignmentExpression(stmt.expression, { operator: '=' }) &&
    t.isIdentifier(stmt.expression.right, { name })
  )
}
