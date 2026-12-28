/**
 * reactiveSpread — the attributes of an element written with `{...obj}`.
 *
 * The compiler passes the element's sources in source order: each spread
 * argument, with the attributes written before the last spread grouped into
 * object literals. `<a class="x" {...rest} title="t">` binds
 * `() => [{ class: 'x' }, rest]` and skips `title`, which the element sets on
 * its own. A later key wins over an earlier one, as in JSX.
 *
 * Every run reads every key again: a rest object keeps its identity while its
 * values change, so the sources can't be compared as a whole. Only keys whose
 * value changed are written, and a key that is gone is removed.
 *
 * Keys are classified the way the compiler classifies attribute names:
 * - events (`onClick`, `click`) go in the `__onct_<type>` slot the document
 *   delegate reads, as `delegateEvent` does. Only functions are installed;
 *   an event key never becomes an attribute.
 * - `class`/`className`, `style`, `value` and `visible` write the way their
 *   own helpers do, boolean attributes toggle, and the rest are attributes.
 * - `children`, `key`, `ref` and `dangerouslySetInnerHTML` are not attributes
 *   and are skipped, as are keys that are not valid attribute names and
 *   `srcdoc`, which only the template writes. On an SVG animation element,
 *   `attributeName`, `to`, `from`, `by` and `values` are the template's too.
 * - Nothing is assigned as an element property: a key such as `innerHTML`
 *   is an ordinary attribute.
 *
 * The spread object, not the template, picks the attribute names, so every
 * value written as a plain attribute goes through `sanitizeAttr`, which
 * checks the value of a URL attribute.
 */

import type { Disposer } from './disposer'
import { bind } from './bind'
import { ensureDelegate } from './delegate-dispatch'
import { classWriter } from './reactive-class'
import { styleWriter } from './reactive-style'
import { dropEmptyStyle } from './patch'
import { valueWriter } from './reactive-value'
import { attrText } from './attr-value'
import { sanitizeAttr } from '../xss'

type Write = (v: unknown) => void

interface SpreadState {
  /** Name (see `spreadKeyName`) → value last applied. */
  values: Map<string, unknown>
  /** Stateful writers for `class`, `style` and `value`, created on first use. */
  writers: Map<string, Write>
  /** Whether the element is an SVG animation element. */
  animation: boolean
}

// The compiler's EVENT_NAMES (vite-plugin-gea/src/utils/events.ts). A test
// keeps the two lists equal.
let eventNames: ReadonlySet<string> | undefined
export function spreadEventNames(): ReadonlySet<string> {
  return (eventNames ??= new Set([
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
  ]))
}

/** The compiler's `eventTypeOf` (vite-plugin-gea/src/utils/events.ts): the
 * event an `on` name listens to, from the name in lower case. */
export function spreadEventType(lower: string): string {
  if (lower === 'doubleclick') return 'dblclick'
  if (lower === 'begin') return 'beginEvent'
  if (lower === 'end') return 'endEvent'
  if (lower === 'repeat') return 'repeatEvent'
  return lower
}

// The compiler's STATE_PROPERTIES: the attribute and the property of that name.
export const SPREAD_STATE: ReadonlySet<string> = new Set(['checked', 'selected', 'indeterminate', 'muted'])

// The compiler's BOOL_ATTRS (generator-attrs.ts), kept equal by the same test.
export const SPREAD_BOOL_ATTRS: ReadonlySet<string> = new Set([
  'disabled',
  'checked',
  'readonly',
  'readOnly',
  'hidden',
  'required',
  'autofocus',
  'autoFocus',
  'multiple',
  'selected',
  'open',
  'indeterminate',
  'allowfullscreen',
  'allowFullScreen',
  'async',
  'autoplay',
  'autoPlay',
  'controls',
  'default',
  'defer',
  'disablepictureinpicture',
  'disablePictureInPicture',
  'disableremoteplayback',
  'disableRemotePlayback',
  'formnovalidate',
  'formNoValidate',
  'inert',
  'ismap',
  'isMap',
  'itemscope',
  'itemScope',
  'loop',
  'muted',
  'nomodule',
  'noModule',
  'novalidate',
  'noValidate',
  'playsinline',
  'playsInline',
  'reversed',
])

const NOT_ATTRIBUTES = new Set(['children', 'key', 'ref', 'dangerouslySetInnerHTML'])

// Attributes only the template writes, matched in any letter case: `srcdoc`
// holds a frame's whole document. The compiler keeps a `srcdoc` written before
// a spread out of the spread, so it still applies.
const TEMPLATE_ONLY = new Set(['srcdoc'])

// SVG animation elements, and the attributes only their template writes: which
// attribute is animated, and the values it takes. Both are matched in any
// letter case (an HTML parser lowercases `animateMotion` outside a browser).
// Elsewhere these are ordinary attributes, such as `values` on `feColorMatrix`.
// The compiler's lists (walk.ts), kept equal by a test.
export const SPREAD_ANIMATION_ELEMENTS: ReadonlySet<string> = new Set([
  'animate',
  'set',
  'animatemotion',
  'animatetransform',
])
export const SPREAD_ANIMATION_ATTRIBUTES: ReadonlySet<string> = new Set(['attributename', 'to', 'from', 'by', 'values'])

// A valid attribute name (the XML Name production, as React checks it).
// `setAttribute` throws on other names, and an HTML serializer would write
// them out unchanged.
const ATTRIBUTE_NAME_START =
  ':A-Z_a-z\\u00C0-\\u00D6\\u00D8-\\u00F6\\u00F8-\\u02FF\\u0370-\\u037D\\u037F-\\u1FFF\\u200C-\\u200D\\u2070-\\u218F\\u2C00-\\u2FEF\\u3001-\\uD7FF\\uF900-\\uFDCF\\uFDF0-\\uFFFD'
// The combining marks come first in their class, where no character precedes
// them (`no-misleading-character-class`).
const ATTRIBUTE_NAME = new RegExp(
  '^[' + ATTRIBUTE_NAME_START + '][\\u0300-\\u036F' + ATTRIBUTE_NAME_START + '\\-.0-9\\u00B7\\u203F-\\u2040]*$',
)

/**
 * The name a spread key is applied under: `on:<event type>` for an event,
 * `class` and `for` for `className` and `htmlFor`, the key itself otherwise,
 * or null for a key that is not an attribute. The compiler names the
 * attributes it skips the same way.
 *
 * An `on*` key is an event in any letter case: `setAttribute` lowercases an
 * HTML attribute name, so `ONCLICK` must not reach it.
 */
export function spreadKeyName(key: string): string | null {
  if (NOT_ATTRIBUTES.has(key) || !ATTRIBUTE_NAME.test(key) || TEMPLATE_ONLY.has(key.toLowerCase())) return null
  if (/^on./i.test(key)) return 'on:' + spreadEventType(key.slice(2).toLowerCase())
  if (spreadEventNames().has(key)) return 'on:' + key
  if (key === 'className') return 'class'
  if (key === 'htmlFor') return 'for'
  return key
}

/** `skip` names (see `spreadKeyName`) the attributes written after the last
 * spread, which the element sets itself. */
export function reactiveSpread(
  el: Element,
  d: Disposer,
  root: object,
  skip: readonly string[] | null,
  pathOrGetter: readonly string[] | (() => unknown),
): void {
  const state = newState(el)
  bind(d, root, pathOrGetter, (sources) => patchSpread(el, state, sources, skip))
}

/** `reactiveSpread` for sources that never change: apply them once. */
export function spreadAttrs(el: Element, skip: readonly string[] | null, sources: unknown): void {
  patchSpread(el, newState(el), sources, skip)
}

function newState(el: Element): SpreadState {
  return {
    values: new Map(),
    writers: new Map(),
    animation: SPREAD_ANIMATION_ELEMENTS.has(el.localName.toLowerCase()),
  }
}

function patchSpread(el: Element, state: SpreadState, sources: unknown, skip: readonly string[] | null): void {
  const next = new Map<string, unknown>()
  if (Array.isArray(sources)) {
    for (let i = 0; i < sources.length; i++) collect(next, sources[i], skip, state.animation)
  }
  const prev = state.values
  for (const name of prev.keys()) {
    if (!next.has(name)) clear(el, state, name)
  }
  for (const [name, v] of next) {
    // Objects (style and class objects) can change in place, so they are
    // always written; their writers diff against what they applied. So is
    // the state of a control, which the user changes without the spread
    // knowing: its writer compares with the element, as a binding to it does.
    if (
      prev.has(name) &&
      prev.get(name) === v &&
      (v === null || typeof v !== 'object') &&
      name !== 'value' &&
      !SPREAD_STATE.has(name)
    )
      continue
    write(el, state, name, v)
  }
  state.values = next
}

function collect(out: Map<string, unknown>, source: unknown, skip: readonly string[] | null, animation: boolean): void {
  if (source === null || typeof source !== 'object') return
  const obj = source as Record<string, unknown>
  // Own keys only, as JSX spread copies them (`Object.assign`): an inherited
  // key is not one of the object's attributes.
  for (const key of Object.keys(obj)) {
    const name = spreadKeyName(key)
    if (name === null || (skip !== null && skip.indexOf(name) !== -1)) continue
    if (animation && SPREAD_ANIMATION_ATTRIBUTES.has(name.toLowerCase())) continue
    out.set(name, obj[key])
  }
}

function writerFor(el: Element, state: SpreadState, name: string): Write {
  let w = state.writers.get(name)
  if (!w) {
    w = name === 'class' ? classWriter(el) : name === 'style' ? styleWriter(el) : valueWriter(el as HTMLInputElement)
    state.writers.set(name, w)
  }
  return w
}

function write(el: Element, state: SpreadState, name: string, v: unknown): void {
  if (name.startsWith('on:')) {
    const type = name.slice(3)
    if (typeof v === 'function') {
      ensureDelegate(el, type)
      ;(el as unknown as Record<string, unknown>)['__onct_' + type] = v
    } else {
      ;(el as unknown as Record<string, unknown>)['__onct_' + type] = undefined
    }
    return
  }
  if (name === 'class' || name === 'style' || name === 'value') {
    writerFor(el, state, name)(v)
    return
  }
  if (name === 'visible') {
    ;(el as HTMLElement).style.display = v ? '' : 'none'
    if (v) dropEmptyStyle(el)
    return
  }
  if (SPREAD_BOOL_ATTRS.has(name)) {
    const on = !!v
    // The state of a control is its property: see `reactive-state.ts`. An
    // element that has no such property takes the attribute alone.
    const state = SPREAD_STATE.has(name) && name in el ? (el as unknown as Record<string, boolean>) : undefined
    // `indeterminate` has no attribute.
    if (!state || name !== 'indeterminate') el.toggleAttribute(name, on)
    if (state && state[name] !== on) state[name] = on
    return
  }
  // A function is a callback prop passed through, not an attribute value.
  const text = typeof v === 'function' ? null : attrText(name, v)
  if (text === null) el.removeAttribute(name)
  else el.setAttribute(name, sanitizeAttr(localName(name), text))
}

/** `xlink:href` → `href`: `sanitizeAttr` knows URL attributes by local name. */
function localName(name: string): string {
  const colon = name.indexOf(':')
  return colon === -1 ? name : name.slice(colon + 1)
}

function clear(el: Element, state: SpreadState, name: string): void {
  if (name === 'class' || name === 'style' || name === 'value') {
    writerFor(el, state, name)(undefined)
    state.writers.delete(name)
    return
  }
  if (name === 'visible') {
    ;(el as HTMLElement).style.display = ''
    dropEmptyStyle(el)
    return
  }
  write(el, state, name, undefined)
}
