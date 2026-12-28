import type { Slot } from './generator-types.ts'
import { EVENT_NAMES, toGeaEventType } from '../../utils/events.ts'

export function escapeAttr(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/"/g, '&quot;')
}

export function escapeUnquotedAttr(s: string): string {
  return s.replace(/&/g, '&amp;')
}

export function canOmitAttrQuotes(value: string): boolean {
  return value !== '' && !/[\s"'=<>`]/.test(value)
}

export function normalizeAttrName(name: string): string {
  if (name === 'className') return 'class'
  if (name === 'htmlFor') return 'for'
  return name
}

/**
 * Classify a JSX attribute name into a reactive slot kind.
 * Event names can be either bare (`click`, `input`) or prefixed (`onClick`).
 * `web` is false for a native build, which has a list of its own for the
 * attributes that are there or not.
 */
export function classifyAttrKind(name: string, web = true): Slot['kind'] {
  if (EVENT_NAMES.has(name)) return 'event'
  if (name.startsWith('on') && name.length > 2) return 'event'
  if (name === 'class' || name === 'className') return 'class'
  if (name === 'style') return 'style'
  if (name === 'value') return 'value'
  if (name === 'visible') return 'bool'
  if (name === 'ref') return 'ref'
  if (name === 'dangerouslySetInnerHTML') return 'html'
  if ((web ? BOOL_ATTRS : NATIVE_BOOL_ATTRS).has(name)) return 'bool'
  return 'attr'
}

/**
 * The attributes a native build takes as there or not. The slot kind is
 * written into the IR, and the native renderer decides by it how an attribute
 * is drawn, so this list changes only together with that renderer.
 */
export const NATIVE_BOOL_ATTRS = new Set([
  'disabled',
  'checked',
  'readonly',
  'readOnly',
  'hidden',
  'required',
  'autofocus',
  'multiple',
  'selected',
  'open',
  'indeterminate',
  'contenteditable',
  'contentEditable',
])

/**
 * Attributes that are there or not: `false` takes one away, anything truthy
 * writes it without a value. Every boolean attribute of HTML is here, in the
 * spelling of the attribute and in the camel case JSX is often written in.
 * The runtime keeps the same list for spreads (`reactive-spread.ts`).
 */
export const BOOL_ATTRS = new Set([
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

/**
 * Attributes that only give an element the state it starts with. The state
 * itself is the property of the same name, which a browser build writes.
 */
export const STATE_PROPERTIES = new Set(['checked', 'selected', 'indeterminate', 'muted'])

/**
 * Ordinary attributes that keep `false` as the word: on every other one
 * `false` takes the attribute away. `aria-*` and `data-*` keep it too. The
 * runtime's lists are in `attr-value.ts`; a test keeps them equal.
 */
export const KEEPS_FALSE_ATTRS = new Set([
  'contenteditable',
  'draggable',
  'spellcheck',
  'writingsuggestions',
  'value',
  // SVG
  'autoreverse',
  'externalresourcesrequired',
  'focusable',
  'preservealpha',
])

/** Attributes that `true` writes without a value. */
export const EMPTY_FOR_TRUE_ATTRS = new Set(['download', 'capture'])

export function keepsFalse(name: string): boolean {
  const lower = name.toLowerCase()
  return lower.startsWith('aria-') || lower.startsWith('data-') || KEEPS_FALSE_ATTRS.has(lower)
}

/**
 * Whether two properties of one style object can write the same declaration:
 * a shorthand beside one of its longhands, or beside another shorthand of the
 * same family. Such an object is written as a whole, in the order it lists
 * its properties, so that a later one keeps overriding an earlier one when
 * the earlier one changes.
 */
const SHORTHAND_FAMILIES: Array<[RegExp, RegExp]> = [
  [/^margin(-block|-inline)?$/, /^margin(-|$)/],
  [/^padding(-block|-inline)?$/, /^padding(-|$)/],
  [/^scroll-margin(-block|-inline)?$/, /^scroll-margin(-|$)/],
  [/^scroll-padding(-block|-inline)?$/, /^scroll-padding(-|$)/],
  [/^inset(-block|-inline)?$/, /^(inset(-|$)|top$|right$|bottom$|left$)/],
  [
    /^border(-(top|right|bottom|left|block|inline|block-start|block-end|inline-start|inline-end|color|style|width|radius|image|block-color|block-style|block-width|inline-color|inline-style|inline-width))?$/,
    /^border(-|$)/,
  ],
  [/^outline$/, /^outline(-|$)/],
  [/^background(-position)?$/, /^background(-|$)/],
  [/^font(-variant|-synthesis)?$/, /^(font(-|$)|line-height$)/],
  [/^flex(-flow)?$/, /^flex(-|$)/],
  [/^grid(-area|-row|-column|-template)?$/, /^grid(-|$)/],
  [/^gap$/, /^((row-|column-)?gap$|grid-(row-|column-)?gap$)/],
  [/^place-(content|items|self)$/, /^(place|align|justify)-(content|items|self)$/],
  [/^overflow$/, /^overflow(-|$)/],
  [/^overscroll-behavior$/, /^overscroll-behavior(-|$)/],
  [/^transition$/, /^transition(-|$)/],
  [/^animation(-range)?$/, /^animation(-|$)/],
  [/^list-style$/, /^list-style(-|$)/],
  [/^text-decoration$/, /^text-decoration(-|$)/],
  [/^text-emphasis$/, /^text-emphasis(-|$)/],
  [/^(white-space|text-wrap)$/, /^(white-space|text-wrap)(-|$)/],
  [/^columns$/, /^column(s$|-width$|-count$)/],
  [/^column-rule$/, /^column-rule(-|$)/],
  [/^mask(-border)?$/, /^mask(-|$)/],
  [/^offset$/, /^offset(-|$)/],
  [/^container$/, /^container(-|$)/],
  [/^contain-intrinsic-size$/, /^contain-intrinsic-/],
  [/^(scroll|view)-timeline$/, /^(scroll|view)-timeline(-|$)/],
]

export function styleKeysOverlap(keys: string[]): boolean {
  // A vendor prefix names the same property.
  const names = keys.map((k) => k.replace(/^-(webkit|moz|ms|o)-/, ''))
  if (names.length < 2) return false
  if (names.includes('all') || new Set(names).size !== names.length) return true
  for (const [shorthand, family] of SHORTHAND_FAMILIES) {
    if (!names.some((n) => shorthand.test(n))) continue
    let members = 0
    for (const n of names) if (family.test(n)) members++
    if (members > 1) return true
  }
  return false
}

/** HTML void elements — allowed to use self-closing `<tag/>` syntax. Other
 * elements must emit explicit `<tag></tag>` since the browser's HTML parser
 * silently ignores `/>` on non-void tags. */
export const VOID_TAGS = new Set([
  'area',
  'base',
  'br',
  'col',
  'embed',
  'hr',
  'img',
  'input',
  'link',
  'meta',
  'param',
  'source',
  'track',
  'wbr',
])

/** Normalize event attribute name to DOM event type (`onClick` → `click`, `click` → `click`). */
export function normalizeEventAttrName(name: string): string {
  return toGeaEventType(name)
}
