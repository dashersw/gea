/** @jsxImportSource ../src */

import type { Disposer } from '../src/runtime/disposer'
import { Component } from '../src/runtime/component'

import { Fragment, jsx as runtimeJsx, type JSX } from '../src/jsx-runtime'

type IsAny<T> = 0 extends 1 & T ? true : false
type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2
  ? (<T>() => T extends B ? 1 : 2) extends <T>() => T extends A ? 1 : 2
    ? true
    : false
  : false
type Assert<T extends true> = T

// JSX.Element must represent the two actual JSX execution outputs:
// compiler-generated DOM nodes and runtime-only HTML strings.
type _ElementIsNotAny = Assert<IsAny<JSX.Element> extends false ? true : false>
type _ElementOutputContract = Assert<Equal<JSX.Element, Node | string>>

interface CardProps {
  title: string
  count?: number
}

class Card extends Component<CardProps> {}

function Label(props: { text: string }, _disposer?: Disposer): Node {
  return document.createTextNode(props.text)
}

// Runtime-only factories serialize to HTML strings.
const runtimeResult: string = runtimeJsx('div', {})
const fragmentResult: string = Fragment({ children: 'content' })

// Intrinsic attributes must retain useful DOM/event typing.
const intrinsic = <button type="button" click={(event) => event.currentTarget.disabled = true}>Save</button>

// Intrinsic refs match the actual DOM element assigned by the compiler.
let inputRef: HTMLInputElement | null = null
let textareaRef: HTMLTextAreaElement | null = null
const inputWithRef = <input ref={inputRef} />
const textareaWithRef = <textarea ref={textareaRef} />

// @ts-expect-error an input ref cannot target a textarea.
const wrongInputRef = <input ref={textareaRef} />

// Class component props are inferred from Component<P>.
const card = <Card title="Overview" count={2} />

// Function component props are inferred from the first parameter.
const label = <Label text="Status" />

// @ts-expect-error title is required.
const missingTitle = <Card count={2} />

// @ts-expect-error unknown props must be rejected.
const unknownProp = <Card title="Overview" typo />

// @ts-expect-error function component requires text.
const missingText = <Label />

// @ts-expect-error function component rejects unknown props.
const unknownFunctionProp = <Label text="Status" typo />

void [runtimeResult, fragmentResult, intrinsic, card, label, missingTitle, unknownProp, missingText, unknownFunctionProp]
