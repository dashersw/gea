import type { Expression, Statement } from '@babel/types'
import { t } from '../../utils/babel-interop.ts'
import type { EmitContext } from './emit-context.ts'

// A component, its direct functions and its keyed lists share a document
// listener. Avoid a duplicate installation when the parent will install it.
export function emitEventInstall(
  root: Expression,
  eventType: string,
  fast: boolean,
  stmts: Statement[],
  ctx: EmitContext,
): void {
  if (fast && eventType === 'click') {
    if (ctx._documentClickDelegateInstalled || pendingEventsWillInstallDelegateClick(ctx)) return
    ctx._documentClickDelegateInstalled = true
    ctx.importsNeeded.add('ensureClickDelegate')
    stmts.push(t.expressionStatement(t.callExpression(t.identifier('ensureClickDelegate'), [t.cloneNode(root)])))
    return
  }
  const helper = !ctx.embedded ? 'ensureDelegate' : fast ? 'delegateEventFast' : 'delegateEvent'
  const args: Expression[] = [t.cloneNode(root), t.stringLiteral(eventType)]
  // The embedded backend consumes the original handler-pair helpers.
  if (ctx.embedded) args.push(t.arrayExpression([]), t.identifier(ctx.names.disposer))
  ctx.importsNeeded.add(helper)
  stmts.push(t.expressionStatement(t.callExpression(t.identifier(helper), args)))
}

function pendingEventsWillInstallDelegateClick(ctx: EmitContext): boolean {
  const events = ctx._pendingEvents
  if (!events || events.length === 0) return false
  let hasClick = false
  for (const event of events) {
    if (event.eventType !== 'click') continue
    hasClick = true
    if (event.needsCurrentTarget) return false
  }
  return hasClick
}
