import type { Expression, Statement } from '@babel/types'

import { t } from '../../utils/babel-interop.ts'

import { collectBindings, type EmitContext } from './emit-context.ts'
import { contentBranch } from './emit-content.ts'
import { compileJsxToBlock } from './emit-core.ts'
import { substituteBindings } from './emit-substitution.ts'
import { buildMapBranchFn } from './emit-map-branch.ts'
import type { Slot } from '../generator.ts'
import { eagerTrackSkippedReads } from '../utils/path-helpers.ts'
import { isJsxOrNullish, isListTernary } from '../generator/generator-jsx-helpers.ts'

export function emitConditionalSlot(slot: Slot, stmts: Statement[], ctx: EmitContext): void {
  const anchorId = t.identifier('anchor' + slot.index)

  const condFn = t.arrowFunctionExpression([], eagerTrackSkippedReads(substituteBindings(slot.expr, ctx.bindings)))
  const mkTrue = buildBranchFn(slot.payload.mkTrue, ctx)
  if (ctx.web) {
    // One or two branches, before the anchor.
    ctx.importsNeeded.add('conditionalAt')
    const args = [anchorId, t.identifier(ctx.names.disposer), ctx.reactiveRoot, condFn, mkTrue]
    if (slot.payload.mkFalse) args.push(buildBranchFn(slot.payload.mkFalse, ctx))
    stmts.push(t.expressionStatement(t.callExpression(t.identifier('conditionalAt'), args)))
    return
  }
  if (!slot.payload.mkFalse) {
    ctx.importsNeeded.add('conditionalTruthy')
    stmts.push(
      t.expressionStatement(
        t.callExpression(t.identifier('conditionalTruthy'), [
          t.memberExpression(anchorId, t.identifier('parentNode')),
          anchorId,
          t.identifier(ctx.names.disposer),
          ctx.reactiveRoot,
          condFn,
          mkTrue,
        ]),
      ),
    )
    return
  }

  ctx.importsNeeded.add('conditional')
  const mkFalse = slot.payload.mkFalse ? buildBranchFn(slot.payload.mkFalse, ctx) : t.identifier('undefined')

  stmts.push(
    t.expressionStatement(
      t.callExpression(t.identifier('conditional'), [
        t.memberExpression(anchorId, t.identifier('parentNode')),
        anchorId,
        t.identifier(ctx.names.disposer),
        ctx.reactiveRoot,
        condFn,
        mkTrue,
        mkFalse,
      ]),
    ),
  )
}

/**
 * A branch function: `(d) => <node>`. For nested JSX, recursively compile to its
 * own hoisted template + clone block.
 */
function buildBranchFn(branchExpr: any, ctx: EmitContext): Expression {
  if (!branchExpr || t.isNullLiteral(branchExpr) || t.isIdentifier(branchExpr, { name: 'undefined' })) {
    return t.arrowFunctionExpression(
      [t.identifier(ctx.names.disposer)],
      t.callExpression(t.memberExpression(t.identifier('document'), t.identifier('createComment')), [
        t.stringLiteral(''),
      ]),
    )
  }
  if (t.isStringLiteral(branchExpr)) {
    return t.arrowFunctionExpression(
      [t.identifier(ctx.names.disposer)],
      t.callExpression(t.memberExpression(t.identifier('document'), t.identifier('createTextNode')), [branchExpr]),
    )
  }
  if (t.isJSXElement(branchExpr) || t.isJSXFragment(branchExpr)) {
    // Recursive lowering: branch becomes its own template + clone block
    const block = compileJsxToBlock(branchExpr, ctx)
    return t.arrowFunctionExpression([t.identifier(ctx.names.disposer)], block)
  }
  // Nested conditional alternates (`cond1 ? <A> : cond2 ? <B> : <C>`) or
  // `cond && <X>` chains — produced by `foldEarlyReturnGuards` from multiple
  // `if (...) return <JSX>` guards. Wrap in a JSXFragment with an expression
  // container so `compileJsxToBlock` routes them through the normal slot path
  // (which re-enters here recursively for each inner ternary level).
  if (isNestableConditionalExpression(branchExpr)) {
    const fragment = t.jsxFragment(t.jsxOpeningFragment(), t.jsxClosingFragment(), [
      t.jsxExpressionContainer(branchExpr as Expression),
    ])
    const block = compileJsxToBlock(fragment, ctx)
    return t.arrowFunctionExpression([t.identifier(ctx.names.disposer)], block)
  }
  // Compiler-emitted hoisted-const IIFE (tagged by foldEarlyReturnGuards and
  // foldConditionalReturn).
  if (
    t.isCallExpression(branchExpr) &&
    branchExpr.arguments.length === 0 &&
    (branchExpr.callee as any).__geaHoistedIIFE &&
    t.isBlockStatement((branchExpr.callee as any).body)
  ) {
    const block = (branchExpr.callee as any).body as any
    const last = block.body[block.body.length - 1]
    if (
      last &&
      t.isReturnStatement(last) &&
      last.argument &&
      (t.isJSXElement(last.argument) || t.isJSXFragment(last.argument))
    ) {
      // A class template applies outer bindings to the hoisted initializers first.
      const stmts = block.body.slice(0, -1)
      const hoisted = ctx.bindBranchLocals ? [] : stmts.map((s: any) => substituteBindings(s, ctx.bindings))
      // Extend ctx.bindings with the hoisted consts so JSX references inline
      // through to the reactive source (otherwise a captured string/number
      // local would freeze the value at mount time).
      const saved = new Map(ctx.bindings)
      let inner: any
      let kept: Statement[] | null = null
      try {
        // A function component binds the statements as written, as its body
        // does, so a `const` in a guard's block can shadow an outer binding.
        if (ctx.bindBranchLocals) kept = ctx.bindBranchLocals(stmts, ctx.bindings)
        else collectBindings(hoisted as any, ctx.bindings)
        inner = compileJsxToBlock(last.argument as any, ctx)
        // A function component keeps the branch's statements as its body
        // keeps them: the branch factory runs untracked, once per mount.
        if (kept) kept = kept.map((s) => substituteBindings(s, ctx.bindings))
      } finally {
        ctx.bindings.clear()
        for (const [k, v] of saved) ctx.bindings.set(k, v)
      }
      if (kept)
        return t.arrowFunctionExpression([t.identifier(ctx.names.disposer)], t.blockStatement([...kept, ...inner.body]))
      // A class template drops ALL VariableDeclarations. Every identifier in
      // hoisted consts has been registered via collectBindings and gets inlined
      // into JSX slot expressions via substituteBindings — the kept `const`
      // statements would be dead code at best and eager-read hazards at
      // worst (they'd execute inside the branch factory, which runs inside
      // the enclosing withTracking scope). ExpressionStatements are kept
      // for side-effect preservation.
      const keptHoisted = hoisted.filter((s: any) => !t.isVariableDeclaration(s))
      const combined = t.blockStatement([...keptHoisted, ...inner.body])
      return t.arrowFunctionExpression([t.identifier(ctx.names.disposer)], combined)
    }
  }
  // Bare identifier / expression — substitute bindings and handle three cases:
  //  1. Identifier/MemberExpression: wrap in a text node (stringified).
  //  2. `xs.map(item => <jsx/>)`: emit a wrapped keyed-list.
  //  3. Anything else: empty comment placeholder.
  const substituted = substituteBindings(branchExpr, ctx.bindings)
  const listBranch =
    t.isCallExpression(substituted) &&
    t.isMemberExpression(substituted.callee) &&
    !substituted.callee.computed &&
    t.isIdentifier(substituted.callee.property, { name: 'map' }) &&
    substituted.arguments.length >= 1 &&
    (t.isArrowFunctionExpression(substituted.arguments[0]) || t.isFunctionExpression(substituted.arguments[0]))
  // A browser build shows any other expression through the generic content
  // slot, which follows what the expression reads.
  if (ctx.web && !listBranch) return contentBranch(substituted as Expression, ctx)
  if (t.isIdentifier(substituted) || t.isMemberExpression(substituted)) {
    return t.arrowFunctionExpression(
      [t.identifier(ctx.names.disposer)],
      t.callExpression(t.memberExpression(t.identifier('document'), t.identifier('createTextNode')), [
        t.callExpression(t.identifier('String'), [substituted as Expression]),
      ]),
    )
  }
  // Detect `<sourceExpr>.map(<arrow>)` with a JSX body — emit an inline keyedList branch.
  if (
    t.isCallExpression(substituted) &&
    t.isMemberExpression(substituted.callee) &&
    !substituted.callee.computed &&
    t.isIdentifier(substituted.callee.property, { name: 'map' }) &&
    substituted.arguments.length >= 1 &&
    (t.isArrowFunctionExpression(substituted.arguments[0]) || t.isFunctionExpression(substituted.arguments[0]))
  ) {
    return buildMapBranchFn(substituted, ctx)
  }
  // Generic fallback: empty comment.
  return t.arrowFunctionExpression(
    [t.identifier(ctx.names.disposer)],
    t.callExpression(t.memberExpression(t.identifier('document'), t.identifier('createComment')), [
      t.stringLiteral(''),
    ]),
  )
}

// Mirrors `isWalkableConditionalExpression` from ir.ts (and the JSX walker's
// own recognition): a ConditionalExpression or `&&` LogicalExpression that has
// at least one JSX-or-nullish arm. These are the shapes `foldEarlyReturnGuards`
// emits from chained `if (cond) return <JSX>` guards; if buildBranchFn doesn't
// recognise them, every nested level beyond the outermost ternary collapses
// to the "Generic fallback: empty comment" path above and silently drops the
// JSX subtree.
function isNestableConditionalExpression(node: t.Node): boolean {
  if (t.isConditionalExpression(node)) {
    return isJsxOrNullish(node.consequent) || isJsxOrNullish(node.alternate) || isListTernary(node)
  }
  if (t.isLogicalExpression(node) && node.operator === '&&') {
    return isJsxOrNullish(node.right)
  }
  return false
}

/**
 * Build a branch fn for a bare `xs.map(item => <jsx/>)` expression. Creates a
 * `<span style="display:contents">` wrapper, inserts a comment anchor inside,
 * and wires `keyedList` to reconcile the list against that anchor. The span is
 * returned so `conditional` can insert it in one piece.
 */
