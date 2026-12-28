# Rendering

## Conditional Rendering

Use `&&` for conditional blocks:

```jsx
{step === 1 && <StepOne onContinue={() => store.setStep(2)} />}
{step === 2 && <StepTwo onBack={() => store.setStep(1)} />}
```

Use ternary for either/or:

```jsx
{!paymentComplete
  ? <PaymentForm onPay={handlePay} />
  : <div class="success">Payment complete</div>
}
```

Under the hood, conditional children are compiled into `<template>` markers with swap logic — no wasted DOM nodes when the condition is false.

## List Rendering

Use `.map()` with a `key` prop to render arrays:

```jsx
<ul>
  {todos.map(todo => (
    <TodoItem
      key={todo.id}
      todo={todo}
      onToggle={() => store.toggle(todo.id)}
      onRemove={() => store.remove(todo.id)}
    />
  ))}
</ul>
```

The `key` prop is **required** for efficient list diffing. Gea uses `applyListChanges` internally to handle:

- **Append** — new items added to the end
- **Delete** — items removed from any position
- **Add** — items inserted at any position
- **Reorder** — items moved (e.g., after `sort`)
- **Swap** — two items exchanged positions

Only the DOM nodes that actually changed are touched — unchanged items stay in place.

Give each row a key of its own where you can. Two rows with one key, the same object twice in the array or two objects with one id, are each shown and kept, but such a list is compared row by row at every change. A class that a row takes from its key, as in `class={{ on: store.selected === item.id }}`, is given to every row that has the key. A write to the field a key comes from is followed: the row is shown under its new key, with the classes and the content a fresh render would give it.

The `key` value defaults to `item.id` when present. You can use any property as the key:

```jsx
{options.map(option => (
  <li key={option.value}>{option.label}</li>
))}
```

When the items themselves are primitives (strings, numbers), use the item directly as the key:

```jsx
{tags.map(tag => (
  <span key={tag}>{tag}</span>
))}
```

Callbacks inside `.map()` use event delegation. The framework resolves which array item was targeted from the **row root’s DOM `id`**: the compiler injects a stable generated id (`${componentId}-${listBinding}-gk-${encodeURIComponent(key)}`) when you don’t set `id` yourself, or preserves your `id` when you do.

## Initial Rendering

Components are instantiated with `new` and inserted into the DOM with `.render()`:

```ts
import App from './app'

const app = new App()
app.render(document.getElementById('app'))
```

The `render(rootEl, index?)` method:

1. Evaluates the `template()` method to produce an HTML string
2. Parses that string into a DOM element
3. Inserts it into the given parent element
4. Sets up reactive observers for all state paths used in the template

After the initial render, the component never re-renders its entire template. State changes trigger surgical patches — only the specific DOM nodes that depend on the changed state paths are updated.
