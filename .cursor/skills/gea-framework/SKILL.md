---
name: gea-framework
description: Use when creating Gea applications, components, stores, routes, SSR entry points, JSX templates, or working with Gea reactivity and DOM patching.
---

# Gea Framework

Gea is a lightweight, reactive JavaScript UI framework built on the principle that JS code should be simple and understandable. It compiles JSX into efficient DOM operations at build time via a Vite plugin, uses proxy-based stores for state management, and employs event delegation for all user interactions. There is no virtual DOM — the Vite plugin analyzes your JSX templates and generates surgical DOM patches that update only the elements that depend on changed state.

Gea introduces no new programming concepts. There are no signals, no hooks, no dependency arrays, and no framework-specific primitives. Stores are classes with state and methods. Components are classes with a `template()` method or plain functions. Computed values are getters. The compile-time Vite plugin is the only "magic" — it analyzes ordinary JavaScript and wires up reactivity invisibly, so you write regular OOP/functional code that is fully reactive under the hood.

Read `reference.md` in this skill directory for the full API surface and detailed examples.

## Core Concepts

### Stores

A **Store** holds shared application state. Extend the `Store` class, declare reactive properties as class fields, and add methods that mutate them. The store instance is wrapped in a deep `Proxy` that tracks every property change and batches notifications via `queueMicrotask`.

```ts
import { Store } from '@geajs/core'

class CounterStore extends Store {
  count = 0

  increment() {
    this.count++
  }
  decrement() {
    this.count--
  }
}

export default new CounterStore()
```

Key rules:

- Always export a **singleton instance** (`export default new MyStore()`), not the class.
- Mutate properties directly — `this.count++` triggers reactivity automatically.
- Use **getters** for derived/computed values — they re-evaluate on each access.
- Array mutations (`push`, `pop`, `splice`, `sort`, `reverse`, `shift`, `unshift`) are intercepted and produce fine-grained change events.
- An object or array has **one value** in the stores, wherever it is read (a field, a getter, a list row, a child's props, another store): `store.picked === store.items[1]` after `store.picked = store.items[1]`, and `store.items.indexOf(store.picked)` finds it. A change belongs to the object: what read a field of it is updated when that field is written, whichever field, getter or store it was reached through.
- Replacing an array with a superset (same prefix + new items) is detected as an efficient `append` operation.

### Components

Gea has two component styles. Both compile to the same internal representation.

#### Class Components

Extend `Component` and implement a `template(props)` method that returns JSX. Class components can hold their own reactive properties — use them when you need local, transient UI state.

```jsx
import { Component } from '@geajs/core'

export default class Counter extends Component {
  count = 0

  increment() { this.count++ }
  decrement() { this.count-- }

  template() {
    return (
      <div class="counter">
        <span>{this.count}</span>
        <button click={this.increment}>+</button>
        <button click={this.decrement}>-</button>
      </div>
    )
  }
}
```

Event handlers accept both method references (`click={this.increment}`) and arrow functions (`click={() => this.increment()}`). Use method references for simple forwarding; use arrow functions when passing arguments or composing logic.

Use class components when you need **local component state** or lifecycle hooks.

#### Function Components

Export a default function that receives props and returns JSX. The Vite plugin converts it to a class component internally.

```jsx
export default function Greeting({ name }) {
  return <h1>Hello, {name}!</h1>
}
```

Use function components for **stateless, presentational UI**.

### Props and Data Flow

Props follow JavaScript's native value semantics:

- **Objects and arrays** passed as props are the parent's reactive proxy. The child can mutate them directly, and both parent and child DOM update — two-way binding with zero ceremony.
- **Primitives** are copies. Reassigning a primitive prop in the child updates only the child's DOM — the parent is unaffected.

No `emit`, no `v-model`, no callback props needed for object/array mutations. Deep nesting works the same way — as long as the same reference is passed down, reactivity propagates across the entire tree.

### Component State vs. Stores

| Concern                                         | Where it lives    | When to use                                                         |
| ----------------------------------------------- | ----------------- | ------------------------------------------------------------------- |
| Shared app data (todos, user, cart)             | Store             | Data accessed by multiple components or persisted across navigation |
| Derived / computed values                       | Store getters     | Values calculated from store state                                  |
| Local, transient UI state (editing mode, hover) | Component properties | Ephemeral state that no other component needs                       |

A class component can have **both** local state and read from external stores:

```jsx
export default class TodoItem extends Component {
  editing = false
  editText = ''

  template({ todo, onToggle, onRemove }) {
    const { editing, editText } = this
    return (
      <li class={{ 'todo-item': true, editing }}>
        <span dblclick={this.startEditing}>{todo.text}</span>
        {/* ... */}
      </li>
    )
  }
}
```

### Multiple Stores

Split state into domain-specific stores. Each store is an independent singleton.

```
flight-store.ts    → step, boardingPass
options-store.ts   → luggage, seat, meal
payment-store.ts   → passengerName, cardNumber, paymentComplete
```

Stores can import and call each other:

```ts
class FlightStore extends Store {
  startOver(): void {
    this.step = 1
    optionsStore.reset()
    paymentStore.reset()
  }
}
```

A root component reads from all relevant stores and passes data down as props:

```jsx
export default class App extends Component {
  template() {
    const { step } = flightStore
    const { luggage } = optionsStore
    return <div>{step === 1 && <OptionStep selectedId={luggage} onSelect={id => optionsStore.setLuggage(id)} />}</div>
  }
}
```

## Router

Gea includes a built-in client-side router. The router is a `Store` that reactively tracks `path`, `params`, `query`, and `hash`. Define routes with `setRoutes` or `createRouter`.

### Setup

Create a bare `Router` in `router.ts`. Keep this file free of view imports to avoid circular dependencies (views import `router`, so `router.ts` must not import views).

```ts
// src/router.ts
import { Router } from '@geajs/core'
export const router = new Router()
```

Set routes in `App.tsx` where both the router and view components are available:

```tsx
// src/App.tsx
import { Component, Outlet } from '@geajs/core'
import { router } from './router'
import AppShell from './views/AppShell'
import Home from './views/Home'
import About from './views/About'
import UserProfile from './views/UserProfile'
import NotFound from './views/NotFound'

router.setRoutes({
  '/': {
    layout: AppShell,
    children: {
      '/': Home,
      '/about': About,
      '/users/:id': UserProfile,
    },
  },
  '*': NotFound,
})

export default class App extends Component {
  template() {
    return <Outlet />
  }
}
```

Layouts receive the resolved child as a `page` prop:

```tsx
export default class AppShell extends Component {
  template({ page }: any) {
    return (
      <div class="app">
        <nav>
          <Link to="/" label="Home" />
          <Link to="/about" label="About" />
        </nav>
        <main>{page}</main>
      </div>
    )
  }
}
```

For simple apps without layouts/guards (no circular dependency risk), you can use `createRouter` directly in `router.ts` and render with `<RouterView router={router} />`:

```ts
import { createRouter } from '@geajs/core'
import Home from './views/Home'
import About from './views/About'

export const router = createRouter({
  '/': Home,
  '/about': About,
} as const)
```

```tsx
import { Component, RouterView } from '@geajs/core'
import { router } from './router'

export default class App extends Component {
  template() {
    return <RouterView router={router} />
  }
}
```

### Guards

Guards are synchronous functions on route groups that control access. A guard returns:
- `true` — proceed to the route
- `string` — redirect to that path
- `Component` — render it instead of the route

```ts
import authStore from './stores/auth-store'

const AuthGuard = () => {
  if (authStore.isAuthenticated) return true
  return '/login'
}

router.setRoutes({
  '/login': Login,
  '/': {
    layout: AppShell,
    guard: AuthGuard,
    children: {
      '/dashboard': Dashboard,
      '/settings': Settings,
    },
  },
})
```

Guards on nested groups stack parent → child. Guards are intentionally synchronous — they check store state, not async APIs. For async checks, use `created()` in the component.

### Route Patterns

- Static: `/about`
- Named params: `/users/:id` — extracted as `{ id: '42' }`
- Wildcard: `*` — matches any unmatched path
- Redirects: `'/old': '/new'` — string values trigger a redirect
- Lazy routes: `'/admin': () => import('./views/Admin')` — code-split route components

### Link

Renders an `<a>` tag that navigates with `history.pushState`. Modifier keys (Cmd/Ctrl+click) open in a new tab. Active links receive `data-active` and an `active` class; pass `exact` to require an exact path match.

```jsx
<Link to="/about" label="About" class="nav-link" />
```

### Programmatic Navigation

```ts
import { router } from './router'

router.push('/about')         // pushState
router.navigate('/about')     // alias for push
router.replace('/login')      // replaceState
router.back()
router.forward()
router.go(-2)
```

### Route Parameters

Function components receive matched params as props:

```jsx
export default function UserProfile({ id }) {
  return <h1>User {id}</h1>
}
```

Class components receive them via `created(props)` and `template(props)`. Route params are also available on `router.params`.

### Active State

```ts
router.isActive('/dashboard')  // true if path starts with /dashboard
router.isExact('/dashboard')   // true only for exact match
```

### matchRoute Utility

Use `matchRoute` for manual route matching:

```ts
import { matchRoute } from '@geajs/core'

const result = matchRoute('/users/:id', '/users/42')
// { pattern: '/users/:id', params: { id: '42' } }
```

### RouterView

`RouterView` renders the current route. Use it with a `router` prop for `createRouter` setups, or with an inline `routes` array for quick prototypes:

```jsx
// With createRouter (recommended)
<RouterView router={router} />

// With inline routes (uses the singleton router)
<RouterView routes={[
  { path: '/', component: Home },
  { path: '/about', component: About },
  { path: '/users/:id', component: UserProfile },
]} />
```

## JSX Rules

Gea JSX differs from React JSX in several ways:

| Feature            | Gea                                       | React                                           |
| ------------------ | ------------------------------------------- | ----------------------------------------------- |
| CSS classes        | `class="foo"`                               | `className="foo"`                               |
| Event handlers     | `click={fn}` or `onClick={fn}`               | `onClick={fn}`, `onInput={fn}`, `onChange={fn}` |
| Checked inputs     | `checked={bool}` + `change={fn}`            | `checked={bool}` + `onChange={fn}`              |
| Conditional render | `{cond && <Child />}`                       | Same                                            |
| Lists with keys    | `{arr.map(item => <Item key={item.id} />)}` | Same                                            |
| Dynamic classes    | `class={{ btn: true, on: active }}`         | ``className={`btn ${active ? 'on' : ''}`}``     |

Both native-style (`click`, `change`) and React-style (`onClick`, `onChange`) event attribute names are supported. Native-style is preferred by convention — and required for camelCase events (such as `@geajs/mobile` gestures), because the compiler lowercases the name after `on`. A bare name is a listener when it is a DOM event (`load`, `toggle`, `paste`, `pointerenter`, `scrollend`, the media events and the rest of the compiler's `EVENT_NAMES` list); any other bare name is an HTML attribute. A name that starts with `on` is always a listener, which is how an event your own code dispatches is heard: `onMyEvent` listens to `myevent`. An event that does not bubble reaches the handler on the element it happened on.

A handler is an expression like any other: `click={store.editing ? save : edit}` follows the store, and a call that makes the handler, such as `input={debounce(search)}`, runs once.

With `@geajs/mobile` (use native-style names, e.g. `longTap={fn}`, not `onLongTap={fn}`): `tap`, `longTap`, `swipeRight`, `swipeUp`, `swipeLeft`, `swipeDown`.

### Style Objects

Gea supports React-style inline style objects. The compiler converts static style objects to CSS strings at build time and generates runtime conversion for dynamic values:

```jsx
// Static — compiled to a CSS string at build time (zero runtime cost)
<div style={{ backgroundColor: 'red', fontSize: '14px', fontWeight: 'bold' }}>
  Styled content
</div>

// Dynamic — converted to cssText at runtime
<div style={{ color: this.textColor, opacity: this.isVisible ? 1 : 0 }}>
  Dynamic styling
</div>

// String styles still work (passed through as-is)
<div style={`width:${this.width}px`}>Sized content</div>
```

CSS property names use camelCase (like React). The compiler converts them to kebab-case: `backgroundColor` → `background-color`, `fontSize` → `font-size`.

### `ref` Attribute

Use `ref` to get a direct reference to a DOM element after render:

```jsx
export default class Canvas extends Component {
  canvasEl = null

  template() {
    return (
      <div class="canvas-wrapper">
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

The compiler emits a direct assignment that sets the component property to the DOM element after the template is cloned. Multiple refs on different elements are supported.

### Compiler Errors (Unsupported Patterns)

The Gea compiler throws clear errors for JSX patterns it cannot compile. These are caught at build time, not at runtime:

| Pattern | Error | Fix |
| --- | --- | --- |
| `@dec template() { ... }` | Decorators on `template()` are not supported | Decorate another method instead |
| `<ns:Tag />` | Namespaced JSX tags are not supported | Use the tag without the namespace |
| `<Obj.Comp />` | Member-expression JSX tags are not supported | Import or bind the component to a plain identifier (`<Comp />`) |
| `let x = 0; x++` directly before `return` in `template()` or a function component | Reassigning top-level locals inside `template()` or a function component is not supported | Store mutable state on a class field (`this.x`) or in a `Store` |
| `function Foo([a])` | Non-identifier/object props parameter in function component | Name the parameter (`props`) or destructure an object (`{ label }`) |
| `<div><tr>…</tr></div>`, `<a><a>…</a></a>`, `<button><button>…`, `<select><div>…` | An HTML parser does not keep this part of the template where it is written, so it cannot be rendered | Nest the elements the way HTML allows (a row inside a table, no link inside a link) |

Spreading onto a component tag (`<Comp {...user} />`) gives the component a prop for each key of the object. A prop is looked up in the object when it is read, so the component follows the object like a prop written out by name: a key that is written, added or removed later, or another object in its place, updates what reads the prop. A prop written out after the spread wins over the same key of the object, one written before it gives way, and what stands between the tags is the `children` whatever the object has.

## Rendering

```js
import MyApp from './my-app.jsx'

const app = new MyApp()
app.render(document.getElementById('app'))
```

Components are instantiated with `new`, then `.render(parentEl)` inserts them into the DOM.

## Gea Mobile

The `@geajs/mobile` package extends Gea with mobile-oriented UI primitives:

- **View** — a full-screen `Component` that renders to `document.body` by default.
- **ViewManager** — manages a navigation stack with iOS-style transitions, back gestures, and sidebar support.
- **Sidebar**, **TabView**, **NavBar** — pre-built layout components.
- **PullToRefresh**, **InfiniteScroll** — scroll-driven UI patterns.
- **GestureHandler** — registers `tap`, `longTap`, `swipeRight`, `swipeLeft`, `swipeUp`, `swipeDown` events.

```js
import { View, ViewManager } from '@geajs/mobile'

class HomeView extends View {
  template() {
    return (
      <view>
        <h1>Home</h1>
      </view>
    )
  }
  onActivation() {
    /* called when view enters viewport */
  }
}

const vm = new ViewManager()
const home = new HomeView()
vm.setCurrentView(home)
```

## Project Setup

### Scaffolding a New Project

```bash
npm create gea@latest my-app
cd my-app
npm install
npm run dev
```

The `create-gea` package scaffolds a Vite project with TypeScript, a sample store, class and function components, and the Vite plugin pre-configured.

### Manual Setup

```js
// vite.config.js
import { defineConfig } from 'vite'
import { geaPlugin } from '@geajs/vite-plugin'

export default defineConfig({
  plugins: [geaPlugin()]
})
```

The `@geajs/vite-plugin` Vite plugin handles JSX transformation, reactivity wiring, event delegation generation, and HMR.

## SSR

`@geajs/ssr` provides server rendering and hydration for Gea apps. Use `handleRequest(App, options)` for Fetch-style request handlers, `hydrate(App, element, { storeRegistry })` on the client, and `geaSSR()` in Vite for development middleware. SSR can serialize registered stores, resolve route configs on the server, stream HTML, and inject head tags.

```ts
// server.ts
import { handleRequest } from '@geajs/ssr'
import App from './src/App'
import store from './src/store'

export default handleRequest(App, {
  storeRegistry: { AppStore: store },
})
```

```ts
// src/main.ts
import { hydrate } from '@geajs/ssr/client'
import App from './App'
import store from './store'

hydrate(App, document.getElementById('app'), {
  storeRegistry: { AppStore: store },
})
```

## @geajs/ui Component Library

`@geajs/ui` is a Tailwind-styled, Zag.js-powered component library for Gea. It provides ~35 ready-to-use components: simple styled primitives (Button, Card, Input) and behavior-rich interactive widgets (Select, Dialog, Tabs, Toast). For full usage instructions, component API, and examples, see the **gea-ui-components** skill in `skills/gea-ui-components/`.

## npm Packages

| Package | npm | Description |
| --- | --- | --- |
| `@geajs/core` | [npm](https://www.npmjs.com/package/@geajs/core) | Core framework — stores, components, reactivity, DOM patching |
| `@geajs/ui` | [npm](https://www.npmjs.com/package/@geajs/ui) | Tailwind + Zag.js component library — Button, Select, Dialog, Tabs, Toast, etc. |
| `@geajs/mobile` | [npm](https://www.npmjs.com/package/@geajs/mobile) | Mobile UI primitives — views, navigation, gestures, layout |
| `@geajs/vite-plugin` | [npm](https://www.npmjs.com/package/@geajs/vite-plugin) | Vite plugin — JSX transform, reactivity wiring, HMR |
| `@geajs/ssr` | [npm](https://www.npmjs.com/package/@geajs/ssr) | Server-side rendering, hydration, streaming, store serialization, Vite SSR middleware |
| `create-gea` | [npm](https://www.npmjs.com/package/create-gea) | Project scaffolder (`npm create gea@latest`) |
| `gea-tools` | — | VS Code / Cursor extension for Gea JSX code intelligence |

## VS Code / Cursor Extension

The `gea-tools` extension (in `packages/gea-tools`) provides:

- Component completion inside JSX tags
- Prop completion based on component signatures
- Event attribute completion (`click`, `input`, `change`, etc.)
- Hover details for components and props
- Unknown component warnings

## Documentation

Full documentation is in the `docs/` directory of the repository, structured for GitBook:

- Getting started, core concepts, Gea Mobile, tooling, and API reference
- Comparison pages: React vs Gea, Vue vs Gea
