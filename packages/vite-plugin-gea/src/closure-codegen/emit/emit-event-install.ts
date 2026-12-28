import type { Expression, Statement } from '@babel/types'
import { t } from '../../utils/babel-interop.ts'
import type { EmitContext } from './emit-context.ts'

// A component, its direct functions and its keyed lists share a document
// listener. Avoid a duplicate installation when the parent will install it.
/**
 * The event types that never bubble, and those the browser always sends
 * bubbling. The runtime has the same lists for a handler whose type it
 * learns when the page runs (`delegate-dispatch.ts`). A test keeps them equal.
 */
export const NEVER_BUBBLES: ReadonlySet<string> = new Set([
  'blur',
  'focus',
  'mouseenter',
  'mouseleave',
  'scroll',
  'pointerenter',
  'pointerleave',
])

export const ALWAYS_BUBBLES: ReadonlySet<string> = new Set([
  'click',
  'dblclick',
  'auxclick',
  'contextmenu',
  'mousedown',
  'mouseup',
  'mousemove',
  'mouseover',
  'mouseout',
  'wheel',
  'keydown',
  'keyup',
  'keypress',
  'input',
  'beforeinput',
  'change',
  'submit',
  'reset',
  'focusin',
  'focusout',
  'pointerdown',
  'pointerup',
  'pointermove',
  'pointerover',
  'pointerout',
  'pointercancel',
  'touchstart',
  'touchmove',
  'touchend',
  'touchcancel',
  'dragstart',
  'drag',
  'dragend',
  'dragenter',
  'dragleave',
  'dragover',
  'drop',
  'copy',
  'cut',
  'paste',
])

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
  const helper = !ctx.embedded ? 'delegateOn' : fast ? 'delegateEventFast' : 'delegateEvent'
  const args: Expression[] = [t.cloneNode(root), t.stringLiteral(eventType)]
  // The embedded backend consumes the original handler-pair helpers.
  if (ctx.embedded) args.push(t.arrayExpression([]), t.identifier(ctx.names.disposer))
  // How the document hears the type: on its way up when it always bubbles
  // (nothing is passed), on its way down when it never does (1), both ways
  // for any other (2), since only the event itself can say.
  else if (NEVER_BUBBLES.has(eventType)) args.push(t.numericLiteral(1))
  else if (!ALWAYS_BUBBLES.has(eventType)) args.push(t.numericLiteral(2))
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
