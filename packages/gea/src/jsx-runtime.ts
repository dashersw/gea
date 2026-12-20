import type { JSX as ReactJSX, Ref } from 'react'
import { h } from './h'
import type { ComponentCtor, ComponentInstance } from './runtime/mount'
import type { Renderable } from './runtime/renderable'

type BivariantHandler<E extends Event> = {
  bivarianceHack(event: E): void
}['bivarianceHack']

type ClassValue = string | number | false | null | undefined | ClassValue[] | Record<string, unknown>
type GeaEvent<E extends Event, T extends Element> = Omit<E, 'currentTarget'> & {
  readonly currentTarget: T
}

type GeaInputEvent<T extends Element> = Omit<InputEvent, 'currentTarget' | 'target'> & {
  readonly currentTarget: T
  readonly target: T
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
    ref?: GeaRefTarget<P>
  }

type GeaIntrinsicElements = {
  [K in keyof ReactJSX.IntrinsicElements]: GeaElementProps<ReactJSX.IntrinsicElements[K]>
}

export declare namespace JSX {
  export type Element = Node | string
  export type ElementType = keyof IntrinsicElements | ComponentCtor<any>
  export interface ElementClass extends ComponentInstance<any> {}
  export interface ElementAttributesProperty {
    props: {}
  }
  export interface ElementChildrenAttribute {
    children: {}
  }
  /**
   * The compiler supplies JSX children independently of the component's
   * declared props shape. Runtime Component/mount prop protocols always
   * install an optional `children` thunk when JSX children are present.
   */
  export type LibraryManagedAttributes<C, P> = Omit<P, 'children'> & { children?: Renderable }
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
  return Array.isArray(children) ? h(type, normalized, ...children) : h(type, normalized, children)
}

export const jsxs = jsx

export function Fragment(props: { children?: any }): string {
  const children = props?.children
  return Array.isArray(children) ? children.join('') : (children ?? '')
}
