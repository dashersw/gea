import type { JSX as ReactJSX, Ref } from 'react'
import { createFragmentHTML, h, isFragmentHTML, isGeneratedHTML } from './h'
import type { Disposer } from './runtime/disposer'
import type { ComponentInstance } from './runtime/mount'
import type { Renderable } from './runtime/renderable'
import { GEA_SET_PROPS } from './runtime/internal-symbols'

type BivariantHandler<E extends Event> = {
  bivarianceHack(event: E): void
}['bivarianceHack']

type ClassValue = string | number | false | null | undefined | ClassValue[] | Record<string, unknown>
type GeaEvent<E extends Event, T extends Element> = Omit<E, 'currentTarget'> & {
  readonly currentTarget: T | null
}

type GeaInputEvent<T extends Element> = Omit<InputEvent, 'currentTarget'> & {
  readonly currentTarget: T | null
}

type GeaEventAttributes<T extends Element> = {
  click?: BivariantHandler<GeaEvent<MouseEvent, T>>
  dblclick?: BivariantHandler<GeaEvent<MouseEvent, T>>
  mousedown?: BivariantHandler<GeaEvent<MouseEvent, T>>
  mouseup?: BivariantHandler<GeaEvent<MouseEvent, T>>
  mouseover?: BivariantHandler<GeaEvent<MouseEvent, T>>
  mouseout?: BivariantHandler<GeaEvent<MouseEvent, T>>
  mousemove?: BivariantHandler<GeaEvent<MouseEvent, T>>
  mouseenter?: BivariantHandler<GeaEvent<MouseEvent, T>>
  mouseleave?: BivariantHandler<GeaEvent<MouseEvent, T>>
  contextmenu?: BivariantHandler<GeaEvent<MouseEvent, T>>
  drag?: BivariantHandler<GeaEvent<DragEvent, T>>
  dragend?: BivariantHandler<GeaEvent<DragEvent, T>>
  dragenter?: BivariantHandler<GeaEvent<DragEvent, T>>
  dragleave?: BivariantHandler<GeaEvent<DragEvent, T>>
  dragover?: BivariantHandler<GeaEvent<DragEvent, T>>
  dragstart?: BivariantHandler<GeaEvent<DragEvent, T>>
  drop?: BivariantHandler<GeaEvent<DragEvent, T>>
  input?: BivariantHandler<GeaInputEvent<T>>
  change?: BivariantHandler<GeaEvent<Event, T>>
  submit?: BivariantHandler<GeaEvent<SubmitEvent, T>>
  reset?: BivariantHandler<GeaEvent<Event, T>>
  keydown?: BivariantHandler<GeaEvent<KeyboardEvent, T>>
  keyup?: BivariantHandler<GeaEvent<KeyboardEvent, T>>
  keypress?: BivariantHandler<GeaEvent<KeyboardEvent, T>>
  focus?: BivariantHandler<GeaEvent<FocusEvent, T>>
  blur?: BivariantHandler<GeaEvent<FocusEvent, T>>
  scroll?: BivariantHandler<GeaEvent<Event, T>>
  touchstart?: BivariantHandler<GeaEvent<TouchEvent, T>>
  touchmove?: BivariantHandler<GeaEvent<TouchEvent, T>>
  touchend?: BivariantHandler<GeaEvent<TouchEvent, T>>
  tap?: BivariantHandler<GeaEvent<Event, T>>
  longTap?: BivariantHandler<GeaEvent<Event, T>>
  swipeRight?: BivariantHandler<GeaEvent<Event, T>>
  swipeUp?: BivariantHandler<GeaEvent<Event, T>>
  swipeLeft?: BivariantHandler<GeaEvent<Event, T>>
  swipeDown?: BivariantHandler<GeaEvent<Event, T>>
  pointerdown?: BivariantHandler<GeaEvent<PointerEvent, T>>
  pointerup?: BivariantHandler<GeaEvent<PointerEvent, T>>
  pointermove?: BivariantHandler<GeaEvent<PointerEvent, T>>
  pointerenter?: BivariantHandler<GeaEvent<PointerEvent, T>>
  pointerleave?: BivariantHandler<GeaEvent<PointerEvent, T>>
  pointerover?: BivariantHandler<GeaEvent<PointerEvent, T>>
  pointerout?: BivariantHandler<GeaEvent<PointerEvent, T>>
  pointercancel?: BivariantHandler<GeaEvent<PointerEvent, T>>
  resize?: BivariantHandler<GeaEvent<UIEvent, T>>
  wheel?: BivariantHandler<GeaEvent<WheelEvent, T>>
  animationstart?: BivariantHandler<GeaEvent<AnimationEvent, T>>
  animationend?: BivariantHandler<GeaEvent<AnimationEvent, T>>
  animationiteration?: BivariantHandler<GeaEvent<AnimationEvent, T>>
  transitionstart?: BivariantHandler<GeaEvent<TransitionEvent, T>>
  transitionend?: BivariantHandler<GeaEvent<TransitionEvent, T>>
  transitionrun?: BivariantHandler<GeaEvent<TransitionEvent, T>>
  transitioncancel?: BivariantHandler<GeaEvent<TransitionEvent, T>>
}

type GeaRefTarget<P> = P extends { ref?: infer R }
  ? NonNullable<R> extends Ref<infer T>
    ? T | null
    : never
  : never

type GeaEventTarget<P> = [GeaRefTarget<P>] extends [never]
  ? Element
  : NonNullable<GeaRefTarget<P>> extends Element
    ? NonNullable<GeaRefTarget<P>>
    : Element

type GeaElementProps<P> = Omit<P, 'className' | 'htmlFor' | 'ref'> &
  GeaEventAttributes<GeaEventTarget<P>> & {
    class?: ClassValue
    for?: P extends { htmlFor?: infer F } ? F : string
    htmlFor?: P extends { htmlFor?: infer F } ? F : string
    // Refs are assignment targets: a broader Element slot can safely receive
    // the concrete element, even though its current value is not assignable
    // to the narrower intrinsic element type.
    ref?: GeaRefTarget<P> | Element | null
  }

type GeaIntrinsicElements = {
  [K in keyof ReactJSX.IntrinsicElements]: GeaElementProps<ReactJSX.IntrinsicElements[K]>
}

// A class tag must expose the prop-installation hook used by mount(). Merely
// having a structurally compatible ComponentInstance is insufficient: mount()
// constructs class tags without arguments and only delivers JSX props through
// GEA_SET_PROPS. Function factories may still return structural instances
// because they receive the props directly.
type GeaComponentClass<P> = new () => ComponentInstance<P> & {
  [GEA_SET_PROPS]: (...args: any[]) => void
}

type GeaFunctionComponent<P> = (
  props: P,
  disposer: Disposer,
) => ComponentInstance<P> | Node | string | null | undefined

type GeaLibraryManagedAttributes<P> = P extends unknown
  ? 'children' extends keyof P
    ? P
    : P & { children?: Renderable }
  : never

export declare namespace JSX {
  export type Element = Node | string
  export type ElementType = keyof IntrinsicElements | GeaComponentClass<any> | GeaFunctionComponent<any>
  export interface ElementClass extends ComponentInstance<any> {}
  export interface ElementAttributesProperty {
    props: {}
  }
  export interface ElementChildrenAttribute {
    children: {}
  }
  /**
   * JSX children are an independent runtime channel when a component does
   * not declare children. An explicit children property remains authoritative
   * (including its optionality and narrower value type).
   */
  export type LibraryManagedAttributes<C, P> = GeaLibraryManagedAttributes<P>
  export interface IntrinsicAttributes {
    key?: string | number
  }
  export interface IntrinsicClassAttributes<T> extends IntrinsicAttributes {
    ref?: T
  }
  export interface IntrinsicElements extends GeaIntrinsicElements {}
}

export function jsx(type: any, props: any, key?: string): string {
  const normalized = props == null ? {} : { ...props }
  const children = normalized.children
  delete normalized.children
  if (key !== undefined) normalized.key = key
  if (type === Fragment) return Fragment({ ...normalized, children })
  return Array.isArray(children) ? h(type, normalized, ...children) : h(type, normalized, children)
}

export const jsxs = jsx

function escapeFragmentText(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

function serializeFragmentChild(child: any): string {
  if (child == null || typeof child === 'boolean') return ''
  if (Array.isArray(child)) return child.map(serializeFragmentChild).join('')
  if (typeof child === 'string') {
    if (isFragmentHTML(child)) return child.slice('<!--gea-fragment-->'.length)
    return isGeneratedHTML(child) ? child : escapeFragmentText(child)
  }
  if (typeof child === 'number') return String(child)
  if (typeof child === 'object' && typeof child.nodeType === 'number') {
    if (typeof child.outerHTML === 'string') {
      // Raw-text elements serialize their text without HTML escaping. Escape
      // the complete subtree before it crosses the string/reparse boundary.
      const rawTextTags = new Set(['script', 'style', 'textarea', 'title', 'xmp', 'iframe', 'noembed', 'noframes', 'plaintext'])
      const containsRawText = (element: Element): boolean => {
        if (rawTextTags.has(element.tagName.toLowerCase())) return true
        return Array.from(element.children).some(containsRawText)
      }
      return containsRawText(child) ? escapeFragmentText(child.outerHTML) : child.outerHTML
    }
    if (child.nodeType === 3) return escapeFragmentText(child.textContent ?? '')
    if (child.nodeType === 11) return Array.from(child.childNodes).map(serializeFragmentChild).join('')
    return ''
  }
  return String(child)
}

export function Fragment(props: { children?: Renderable }): string {
  return createFragmentHTML(serializeFragmentChild(props?.children))
}
