/** @jsxImportSource ../src */

import type { Disposer } from '../src/runtime/disposer'
import type { Renderable } from '../src/runtime/renderable'
import type { ComponentInstance } from '../src/runtime/mount'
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

function Label(props: { text: string }, _disposer: Disposer): Node {
  return document.createTextNode(props.text)
}

class Panel extends Component<{ title: string }> {}

// ComponentInstance is a structural runtime contract, not a required base class.
class StructuralCard {
  props: { title: string } = { title: '' }
  el: Element | null = null
  rendered = false

  render(parent: Node): void {
    const node = document.createElement('div')
    node.textContent = this.props.title
    parent.appendChild(node)
    this.el = node
    this.rendered = true
  }

  dispose(): void {
    this.el?.parentNode?.removeChild(this.el)
    this.el = null
  }
}

function StructuralFactory(
  props: { title: string },
  _disposer: Disposer,
): StructuralCard {
  const instance = new StructuralCard()
  instance.props = props
  return instance
}

function TypedChildren(props: { children?: string }): Node {
  return document.createTextNode(String(props.children ?? ''))
}

// JSX-returning functions are valid components even when TypeScript infers Node | string.
function Forward() {
  return <div />
}
const forward = <Forward />

// Union props retain each discriminated branch and its required fields.
type ChoiceProps =
  | { kind: 'text'; text: string }
  | { kind: 'count'; count: number }

function Choice(_props: ChoiceProps): Node {
  return document.createTextNode('choice')
}

const textChoice = <Choice kind="text" text="ok" />
const countChoice = <Choice kind="count" count={3} />

// @ts-expect-error the selected text branch requires text.
const missingTextChoice = <Choice kind="text" />
// @ts-expect-error the selected count branch does not accept text.
const wrongTextChoice = <Choice kind="count" text="no" />

// Both optimized direct functions and mount-mediated functions are valid tags.
function DirectLabel(props: { text: string }): Node {
  return document.createTextNode(props.text)
}

function InstanceLabel(props: { text: string }, _disposer: Disposer): ComponentInstance<{ text: string }> | Node {
  return document.createTextNode(props.text)
}

// Runtime-only factories serialize to HTML strings.
const runtimeResult: string = runtimeJsx('div', {})
const fragmentResult: string = Fragment({ children: 'content' })
const numericFragmentResult: string = Fragment({ children: 42 })
const booleanFragmentResult: string = Fragment({ children: false })

// Intrinsic attributes must retain useful DOM/event typing.
const intrinsic = <button
  type="button"
  click={(event) => {
    if (event.currentTarget) {
      const button: HTMLButtonElement = event.currentTarget
      button.disabled = true
    }
  }}
>
  Save
</button>
const intrinsicForm = <form input={(event) => {
  if (event.currentTarget) {
    const form: HTMLFormElement = event.currentTarget
    // @ts-expect-error target is not guaranteed to be the form receiving the handler.
    const originatingForm: HTMLFormElement = event.target
    void [form, originatingForm]
  }
}} />
const intrinsicTextarea = <textarea input={(event) => {
  if (event.currentTarget) {
    const textarea: HTMLTextAreaElement = event.currentTarget
    textarea.rows = 3
  }
}} />

// The compiler assigns the rendered element into the referenced member.
class RefHost extends Component {
  inputEl: HTMLInputElement | null = null
  textareaEl: HTMLTextAreaElement | null = null
  broadEl: Element | null = null
  invalidRef: string | null = null

  template() {
    const input = <input ref={this.inputEl} />
    const textarea = <textarea ref={this.textareaEl} />

    // A broad destination is intentionally not accepted because it also
    // admits incompatible concrete element refs.

    // @ts-expect-error a non-element destination cannot receive an input.
    const invalidInput = <input ref={this.invalidRef} />
    // @ts-expect-error a textarea destination cannot receive an input.
    const incompatibleInput = <input ref={this.textareaEl} />

    // @ts-expect-error Gea refs are assignment targets, not React callback refs.
    const callbackRef = <input ref={(element) => { this.inputEl = element }} />

    return document.createDocumentFragment()
  }
}

// Class component props are inferred from Component<P>.
const card = <Card title="Overview" count={2} />
// @ts-expect-error class tags must implement the runtime props-installation hook.
const structuralCard = <StructuralCard title="Structural" />
const structuralFactory = <StructuralFactory title="Factory" />

// Function component props are inferred from the first parameter.
const label = <Label text="Status" />
const directLabel = <DirectLabel text="Direct" />
const instanceLabel = <InstanceLabel text="Mounted" />

// Children are an independent runtime channel, even when P omits the field.
const panelWithChildren = <Panel title="Details">Panel body</Panel>
const panelWithoutChildren = <Panel title="Empty" />
const typedChildrenWithText = <TypedChildren>plain text</TypedChildren>
// @ts-expect-error TypedChildren only accepts string children.
const typedChildrenWithNode = <TypedChildren>{document.createTextNode('node')}</TypedChildren>
type _RenderableChildren = Assert<Equal<Renderable, Node | string | number | boolean | null | undefined | readonly Renderable[]>>

// @ts-expect-error title is required.
const missingTitle = <Card count={2} />

// @ts-expect-error unknown props must be rejected.
const unknownProp = <Card title="Overview" typo />

// @ts-expect-error function component requires text.
const missingText = <Label />

// @ts-expect-error function component rejects unknown props.
const unknownFunctionProp = <Label text="Status" typo />

void [runtimeResult, fragmentResult, numericFragmentResult, booleanFragmentResult, intrinsic, intrinsicForm, intrinsicTextarea, card, structuralCard, structuralFactory, label, directLabel, instanceLabel, forward, textChoice, countChoice, missingTextChoice, wrongTextChoice, panelWithChildren, panelWithoutChildren, typedChildrenWithText, typedChildrenWithNode, missingTitle, unknownProp, missingText, unknownFunctionProp, RefHost]
