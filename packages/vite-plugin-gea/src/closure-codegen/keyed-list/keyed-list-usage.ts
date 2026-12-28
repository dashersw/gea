import { t } from '../../utils/babel-interop.ts'

export function createItemBodyReferencesRowDisposer(fn: any): boolean {
  if (!t.isArrowFunctionExpression(fn) || !t.isBlockStatement(fn.body)) return true
  const param3 = fn.params[2]
  if (!t.isIdentifier(param3)) return true
  const dName = param3.name
  const safeCallees = new Set(['delegateEvent'])
  let found = false
  const walk = (node: any, inSafeCall: boolean): void => {
    if (found || !node || typeof node !== 'object') return
    if (t.isIdentifier(node, { name: dName })) {
      if (!inSafeCall) found = true
      return
    }
    const isSafeCall =
      t.isCallExpression(node) && t.isIdentifier(node.callee) && safeCallees.has((node.callee as any).name)
    for (const k of Object.keys(node)) {
      if (k === 'loc' || k === 'start' || k === 'end') continue
      const v = (node as any)[k]
      if (Array.isArray(v)) {
        for (const n of v) walk(n, isSafeCall || inSafeCall)
      } else if (v && typeof v === 'object' && typeof v.type === 'string') {
        walk(v, isSafeCall || inSafeCall)
      }
    }
  }
  walk(fn.body, false)
  return found
}

export function createItemBodyReferencesItemInReactiveGetter(fn: any, itemName: string): boolean {
  if (!t.isArrowFunctionExpression(fn) || !t.isBlockStatement(fn.body)) return false
  const reactiveCallees = new Set([
    'reactiveText',
    'reactiveTextValue',
    'reactiveAttr',
    'reactiveBool',
    'reactiveBoolAttr',
    'reactiveClass',
    'reactiveStyle',
    'reactiveStyleProp',
    'reactiveValue',
    'reactiveValueRead',
    'reactiveSpread',
  ])
  let found = false
  const walkExpr = (e: any): void => {
    if (found || !e || typeof e !== 'object') return
    if (t.isIdentifier(e, { name: itemName })) {
      found = true
      return
    }
    for (const k of Object.keys(e)) {
      if (k === 'loc' || k === 'start' || k === 'end') continue
      const v = (e as any)[k]
      if (Array.isArray(v)) {
        for (const n of v) walkExpr(n)
      } else if (v && typeof v === 'object' && typeof v.type === 'string') walkExpr(v)
    }
  }

  // A function kept by the row runs after the row was built, when the row
  // may stand for another object with the same key.
  const inFunctions = (e: any): void => {
    if (found || !e || typeof e !== 'object') return
    if (t.isFunction(e)) return walkExpr(e.body)
    for (const k of Object.keys(e)) {
      if (k === 'loc' || k === 'start' || k === 'end') continue
      const v = (e as any)[k]
      if (Array.isArray(v)) {
        for (const n of v) inFunctions(n)
      } else if (v && typeof v === 'object' && typeof v.type === 'string') inFunctions(v)
    }
  }

  for (const stmt of fn.body.body) {
    if (t.isVariableDeclaration(stmt)) {
      // A handler given as an expression reads the row when it is read again.
      for (const d of stmt.declarations) {
        if (t.isCallExpression(d.init) && t.isIdentifier(d.init.callee, { name: 'reactiveHandler' })) {
          for (const arg of d.init.arguments) inFunctions(arg)
        }
      }
      if (found) return true
      continue
    }
    if (!t.isExpressionStatement(stmt)) continue
    if (!t.isCallExpression(stmt.expression)) {
      // A handler set on an element.
      inFunctions(stmt.expression)
      if (found) return true
      continue
    }
    const call = stmt.expression
    const callee = t.isIdentifier(call.callee) ? call.callee.name : ''
    // A list inside the row reads its array from the row each time it runs.
    if (callee === 'keyedList') {
      walkExpr(call.arguments[0])
      if (found) return true
      continue
    }
    if (!reactiveCallees.has(callee)) {
      // A condition and its branches, the props of a component, a cleanup.
      for (const arg of call.arguments) inFunctions(arg)
      if (found) return true
      continue
    }
    const last = call.arguments[call.arguments.length - 1]
    if (t.isArrowFunctionExpression(last) || t.isFunctionExpression(last)) {
      walkExpr((last as any).body)
      if (found) return true
    }
  }
  return false
}
