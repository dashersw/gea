/**
 * The names that are an event on an element, written bare: `click={...}`,
 * `paste={...}`, `load={...}`. Every event an element of a page can fire is
 * here, and the gestures Gea adds. Any name can also be written with `on`
 * (`onClick`, `onMyEvent`), which is how an event the page makes itself is
 * listened to.
 *
 * Left out on purpose, because an attribute has the name: `open`, `loop`,
 * `command`, and `begin`, `end` and `repeat` of an SVG animation.
 *
 * The runtime keeps the same list for spreads (`reactive-spread.ts`).
 */
export const EVENT_NAMES = new Set([
  'click',
  'dblclick',
  'mousedown',
  'mouseup',
  'mouseover',
  'mouseout',
  'mousemove',
  'mouseenter',
  'mouseleave',
  'contextmenu',
  'keydown',
  'keyup',
  'keypress',
  'focus',
  'blur',
  'input',
  'change',
  'submit',
  'scroll',
  'touchstart',
  'touchmove',
  'touchend',
  'tap',
  'longTap',
  'swipeRight',
  'swipeUp',
  'swipeLeft',
  'swipeDown',
  'drag',
  'dragstart',
  'dragend',
  'dragover',
  'dragleave',
  'drop',
  'pointerdown',
  'pointerup',
  'pointermove',
  'pointerenter',
  'pointerleave',
  'pointerover',
  'pointerout',
  'pointercancel',
  'resize',
  'reset',
  'wheel',
  'animationstart',
  'animationend',
  'animationiteration',
  'transitionstart',
  'transitionend',
  'transitionrun',
  'transitioncancel',
  'auxclick',
  'focusin',
  'focusout',
  'beforeinput',
  'invalid',
  'formdata',
  'select',
  'selectstart',
  'selectionchange',
  'search',
  'copy',
  'cut',
  'paste',
  'compositionstart',
  'compositionupdate',
  'compositionend',
  'scrollend',
  'touchcancel',
  'dragenter',
  'gotpointercapture',
  'lostpointercapture',
  'pointerrawupdate',
  'load',
  'error',
  'abort',
  'toggle',
  'beforetoggle',
  'close',
  'cancel',
  'play',
  'pause',
  'playing',
  'ended',
  'waiting',
  'seeking',
  'seeked',
  'timeupdate',
  'durationchange',
  'volumechange',
  'ratechange',
  'loadstart',
  'loadeddata',
  'loadedmetadata',
  'canplay',
  'canplaythrough',
  'progress',
  'stalled',
  'suspend',
  'emptied',
  'encrypted',
  'waitingforkey',
  'enterpictureinpicture',
  'leavepictureinpicture',
  'cuechange',
  'slotchange',
  'animationcancel',
  'fullscreenchange',
  'fullscreenerror',
  'contextlost',
  'contextrestored',
  'beforematch',
  'securitypolicyviolation',
  'contentvisibilityautostatechange',
])

/**
 * The type of the event an `on` name listens to, from the name in lower
 * case. A few handlers are named differently from their event: React's
 * `onDoubleClick`, and the three of an SVG animation.
 */
export function eventTypeOf(lower: string): string {
  if (lower === 'doubleclick') return 'dblclick'
  if (lower === 'begin') return 'beginEvent'
  if (lower === 'end') return 'endEvent'
  if (lower === 'repeat') return 'repeatEvent'
  return lower
}

export function toGeaEventType(attrName: string): string {
  if (attrName.startsWith('on') && attrName.length > 2) return eventTypeOf(attrName.slice(2).toLowerCase())
  return attrName
}
