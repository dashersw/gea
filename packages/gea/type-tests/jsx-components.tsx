/** @jsxImportSource ../src */

import type { Disposer } from '../src/runtime/disposer'
import { Component } from '../src/runtime/component'

interface CardProps {
  title: string
  count?: number
}

class Card extends Component<CardProps> {}

function Label(props: { text: string }, _disposer?: Disposer): Node {
  return document.createTextNode(props.text)
}

// Intrinsic attributes must retain useful DOM/event typing.
const intrinsic = <button type="button" click={(event) => event.currentTarget.disabled = true}>Save</button>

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

void [intrinsic, card, label, missingTitle, unknownProp, missingText, unknownFunctionProp]
