# JSX Syntax

Gea uses JSX that is close to standard HTML. The Vite plugin transforms it into HTML template strings at build time — there is no `createElement` or virtual DOM at runtime.

## Attributes

| Gea | HTML equivalent | Notes |
| --- | --- | --- |
| `class="foo"` | `class="foo"` | Use `class`, not `className` |
| `class={{ btn: true, on: active }}` | `class="btn on"` | An object for classes that depend on state |
| `` class={`status-${status}`} `` | `class="status-done"` | A template literal for a name built from a value |
| `value={text}` | `value="..."` | For input elements |
| `checked={bool}` | `checked` | For checkboxes |
| `disabled={bool}` | `disabled` | For buttons/inputs |
| `aria-label="Close"` | `aria-label="Close"` | ARIA attributes pass through |

`false`, `null` and `undefined` take an attribute away, so `href={user && user.url}` gives no `href` while there is no user. The attributes where `false` is a value of its own keep it as the word: `aria-*`, `data-*`, `contenteditable`, `draggable` and `spellcheck`. `true` is written as the word (`aria-expanded="true"`), except on a boolean attribute and on `download`, which are written without a value.

Every boolean attribute of HTML is there or not, whatever value it is given: `disabled`, `hidden`, `required`, `open`, `controls`, `loop`, `muted`, `reversed`, `inert` and the rest.

`checked`, `selected`, `indeterminate`, `muted` and `value` set the state of the control and not only its attribute, so they still decide after the user has clicked or typed. A `<select multiple>` takes an array: `<select multiple value={store.picked}>`.

A class can be a string, an object or an array, and one key of an object can hold several names: `class={{ 'px-2 py-1': compact }}`.

## Event Attributes

Both native-style (`click`, `change`) and React-style (`onClick`, `onChange`) event attribute names are supported. Native-style is preferred by convention.

```jsx
<button click={handleClick}>Click</button>
<input input={handleInput} />
<input change={handleChange} />
<input keydown={handleKeyDown} />
<input blur={handleBlur} />
<input focus={handleFocus} />
<span dblclick={handleDoubleClick}>Text</span>
```

Every DOM event can be listened to this way: `load` and `error` on an image, `toggle` on `<details>`, `close` and `cancel` on a `<dialog>`, `paste`, `invalid`, `pointerenter`, `scrollend`, the media events. A name that starts with `on` is always a listener, which is how an event your own code dispatches is heard: `onMyEvent` listens to `myevent`. `onDoubleClick` listens to `dblclick`.

An event that does not bubble (`focus`, `blur`, `load`, `toggle`, `mouseenter`, `scroll`) reaches the handler on the element it happened on. One that bubbles also reaches the handlers on the elements around it, innermost first, until one calls `stopPropagation()`. An event the page makes itself of a type the browser always sends bubbling, such as `click`, `input` or `keydown`, is heard when it is made to bubble: `new Event('input', { bubbles: true })`.

A handler is an expression like any other. `click={store.editing ? save : edit}` and `click={store.handler}` follow the store, and a call that makes the handler, such as `input={debounce(search)}`, runs once, not on every event.

With `@geajs/mobile`: `tap`, `longTap`, `swipeRight`, `swipeUp`, `swipeLeft`, `swipeDown`.

Event handlers receive the native DOM event:

```jsx
const handleInput = e => {
  store.setName(e.target.value)
}
```

## Spread Attributes

Spread an object onto an HTML element to set several attributes at once:

```jsx
const { children, ...rest } = this.props
return <button class="btn" {...rest}>{children}</button>
```

Keys are applied in source order: a spread overrides the attributes written before it, and attributes written after it override the spread. The spread stays live. When the object changes, changed keys are written and keys that are gone are removed. `on*` keys in any letter case (and bare event names like `click`) become event handlers; one whose value is not a function is ignored. `class`, `style`, `value`, `visible` and boolean attributes work as they do when written directly. `children`, `key`, `ref`, `dangerouslySetInnerHTML` and keys that are not valid attribute names are ignored. No key is assigned as an element property: `innerHTML` in the object is an ordinary `innerhtml` attribute. Spread values for URL attributes (`href`, `src`, `action`, `formaction` and the others `geaSanitizeAttr` lists) go through `geaSanitizeAttr`, which empties a `javascript:`, `vbscript:` or non-image `data:` URL. This includes a URL attribute written before the spread on the same element, since the spread applies it too. `srcdoc` is skipped, and so are `attributeName`, `to`, `from`, `by` and `values` on SVG animation elements (`animate`, `set`, `animateMotion`, `animateTransform`); on other elements, such as `values` on `feColorMatrix`, a spread sets them as usual.

## Differences from React

| Feature | Gea | React |
| --- | --- | --- |
| CSS classes | `class="foo"` | `className="foo"` |
| Event handlers | `click={fn}` or `onClick={fn}` | `onClick={fn}` |
| Input events | `input={fn}` or `onInput={fn}` | `onChange={fn}` |
| Keyboard events | `keydown={fn}` or `onKeyDown={fn}` | `onKeyDown={fn}` |
| Checked inputs | `checked={bool}` + `change={fn}` | `checked={bool}` + `onChange={fn}` |

## Text Interpolation

Use curly braces for dynamic content:

```jsx
<span>{count}</span>
<span>{user.name}</span>
<span>{activeCount} {activeCount === 1 ? 'item' : 'items'} left</span>
```

`true`, `false`, `null` and `undefined` show nothing, so `{isAdmin && 'admin'}` is empty while `isAdmin` is false. Numbers show, `0` included. To show the word, make it a string: `{String(isAdmin)}`.

## When an Expression Throws

An expression can stop having a value while the page is open: `{store.user.name}` once `store.user` is `null`. What it was for then shows nothing (the text is empty, the attribute is gone, neither branch of a condition is shown), the rest of the page is updated as usual, and the error is reported the way an uncaught error is: in the console and to `window.onerror`. When the expression has a value again the page shows it. It is the same in a list: the one row that cannot be read is empty where the expression was, and the other rows are shown, added and moved as usual.

A guard works as written. In `{store.user && <p>{store.user.name}</p>}` nothing is reported when `store.user` becomes `null`: the paragraph goes away in the same update, and only what is still in the page when the update is over can be an error.

The first render is different: an expression that throws there throws to whoever called `render()`.

## Style Objects

Gea supports inline style objects with camelCase property names, like React:

```jsx
// Constant style object
<div style={{ backgroundColor: 'red', fontSize: '14px', fontWeight: 'bold' }}>
  Styled content
</div>

// Dynamic — updated per property at runtime
<div style={{ color: this.textColor, opacity: this.isVisible ? 1 : 0 }}>
  Dynamic styling
</div>
```

Numeric style-object values receive `px` for dimensional properties: a style object containing `height: 120` produces `height: 120px`. Unitless properties such as `opacity` and `lineHeight`, custom properties (`--*`), and zero do not receive added units. Explicit strings keep their units. This is Gea runtime behavior, not a requirement of JSX syntax.

String styles are also supported and passed through as-is:

```jsx
<div style="color:red">Static string</div>
<div style={`width:${size}px`}>Dynamic string</div>
```

Property names use camelCase: `backgroundColor` → `background-color`, `fontSize` → `font-size`.

`null`, `undefined` and `false` leave a declaration out, and so does a value the browser does not accept. A shorthand beside one of its longhands, as in `{{ margin: gap, marginTop: top }}`, applies in the order written, and keeps doing so whichever of the two changes. An element whose last declaration is gone has no `style` attribute.

## `ref` Attribute

Use `ref` to get a direct reference to a DOM element after render:

```jsx
export default class Canvas extends Component {
  canvasEl = null

  template() {
    return (
      <div class="wrapper">
        <canvas ref={this.canvasEl} width="800" height="600"></canvas>
      </div>
    )
  }

  onAfterRender() {
    const ctx = this.canvasEl.getContext('2d')
    ctx.fillRect(0, 0, 100, 100)
  }
}
```

The compiler generates a setup method that assigns the DOM element to the specified property after each render. Multiple refs are supported. For the component's root element, use `this.el` instead.

A ref inside a condition names its element only while the element is in the page: it is `null` once the branch is gone, and names the new element when the branch is shown again. A ref is for one element. Written on the rows of a list it names the row made last, and `null` once that row is removed.

## Component Tags

Components are referenced by their import name in PascalCase. The Vite plugin converts them to kebab-case custom elements internally and passes props via `data-prop-*` attributes.

```jsx
import TodoItem from './todo-item'

<TodoItem todo={todo} onToggle={() => store.toggle(todo.id)} />
```

Single-word component names (e.g., `Link`, `Label`) are automatically prefixed with `gea-` to produce valid custom element tag names (e.g., `gea-link`, `gea-label`). Multi-word PascalCase names naturally contain a hyphen when converted to kebab-case (e.g., `TodoItem` becomes `todo-item`) and are used as-is. This is handled transparently — you always use the PascalCase import name in JSX.

## Type Safety

Gea provides full JSX type-checking via TypeScript's `jsxImportSource` mechanism. This means prop autocompletion, type errors on invalid attributes, and hover-to-inspect types work out of the box in any TypeScript-aware editor — VS Code, Cursor, Vim, Zed, etc. No framework-specific editor plugin is needed.

The type system understands:

- All standard HTML elements and their attributes (inherited from `@types/react`)
- Gea-specific attributes: `class` (instead of `className`), `for` (on `<label>`)
- Short event names: `click`, `input`, `change`, `keydown`, etc.
- Component props declared with `declare props` on class components (optionally typed inside `template()` via `: this['props']` for full end-to-end type safety) or parameter types on function components

To enable type-checking, your `tsconfig.json` needs:

```json
{
  "compilerOptions": {
    "jsx": "react-jsx",
    "jsxImportSource": "@geajs/core"
  }
}
```

Projects scaffolded with `create-gea` have this configured automatically.

## Unsupported Patterns

The compiler throws clear errors at build time for these patterns:

| Pattern | Fix |
| --- | --- |
| Dynamic tag names | Use conditional rendering instead |
| `{() => <div />}` (function as child) | Use named render prop attributes |
| `export function Foo() { return <div /> }` | Use `export default function` |
| Markup an HTML parser moves or drops: `<tr>` outside a table, a link inside a link, a button inside a button, a `<div>` inside a `<select>` | Nest the elements the way HTML allows |

Spreading onto a component tag (`<Comp {...user} />`) gives the component a prop for each key of the object. A prop is looked up in the object when it is read, so the component follows the object like a prop written out by name: a key that is written, added or removed later, or another object in its place, updates what reads the prop. A prop written out after the spread wins over the same key of the object, one written before it gives way, and what stands between the tags is the `children` whatever the object has.
