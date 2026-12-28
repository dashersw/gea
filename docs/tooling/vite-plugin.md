# Vite Plugin

`@geajs/vite-plugin` is the build-time engine that powers Gea's compile-time JSX transforms. It runs as a Vite plugin with `enforce: 'pre'`, processing your `.jsx` and `.tsx` files before other plugins.

## Installation

```bash
npm install -D @geajs/vite-plugin
```

Requires `vite` ^8.0.0 as a peer dependency.

## Configuration

```ts
// vite.config.ts
import { defineConfig } from 'vite'
import { geaPlugin } from '@geajs/vite-plugin'

export default defineConfig({
  plugins: [geaPlugin()]
})
```

No options are needed. The plugin handles everything automatically.

### Options

| Option | Type | Description |
| --- | --- | --- |
| `runtime` | `('observe' \| 'collections' \| 'frozen' \| 'silent' \| 'methods' \| 'keys')[] \| 'all'` | Parts of the store runtime to keep in the build when no compiled module names them. See below. |

Six parts of the store runtime are carried by a build only when the application uses them. The plugin adds a part for every module it compiles that names what the part is for, so an application that uses one in its own code needs no option.

| Part | What it is for | Added for a module that contains |
| --- | --- | --- |
| `observe` | `store.observe(path, handler)` on a compiled store | the word `observe` |
| `collections` | a `Map`, a `Set` or a `Date` in a store | `new Map`, `new Set`, `new Date`, a class that extends one of them, `Map.groupBy` or `structuredClone` |
| `frozen` | an object in a store that is frozen or sealed, or that has a key defined with `Object.defineProperty` | `freeze`, `seal`, `preventExtensions`, `defineProperty` or `defineProperties` |
| `silent` | `store.silent(fn)` | the word `silent` |
| `methods` | a method that changes an array in a store or searches it: `push`, `pop`, `shift`, `unshift`, `splice`, `sort`, `reverse`, `indexOf`, `lastIndexOf`, `includes` | one of those names, or an import of a package |
| `keys` | `delete` of a key of an object in a store, and `Object.hasOwn`, `hasOwnProperty` or `Object.getOwnPropertyDescriptor` asked of one | `delete`, `hasOwn`, `hasOwnProperty`, `getOwnPropertyDescriptor`, `propertyIsEnumerable` or `deleteProperty`, or an import of a package |

Name a part in `runtime` when only code the plugin does not compile needs it: a script loaded apart from the bundle, the browser console, or a dependency in `node_modules` that calls `observe` on your store or hands the application a `Map`. `'all'` keeps every part.

```ts
export default defineConfig({
  plugins: [geaPlugin({ runtime: ['observe', 'collections'] })]
})
```

A page that needs a part its build left out throws an error that names the part and this option. Nothing is skipped silently.

A store that extends `Store` from `@geajs/core` in a file the plugin does not compile always has every part.

## What It Does

### JSX to HTML String Compilation

JSX in your components is transformed into HTML template strings at build time. There is no `createElement` at runtime — templates compile to plain strings.

- `className` is converted to `class`
- Both native-style (`click`) and React-style (`onClick`) event names are accepted
- Component tags become kebab-case custom elements with `data-prop-*` attributes

### Reactive Binding Generation

The plugin analyzes which state paths your template reads and generates `observe()` calls that surgically update only the specific DOM nodes that depend on changed state. This is what eliminates the need for virtual DOM diffing.

For example, if your template reads `counterStore.count`, the plugin generates an observer on the `count` path that updates only the text node displaying that value.

### Event Delegation Wiring

Event handlers in JSX (`click={fn}`, `input={fn}`, etc.) are compiled into an `events` getter that uses event delegation — a single global listener per event type on `document.body`, rather than listeners on each element.

### Function-to-Class Conversion

Function components are automatically converted to class components:

```jsx
// Input: function component
export default function Greeting({ name }) {
  return <h1>Hello, {name}!</h1>
}

// Output: class component (conceptually)
class Greeting extends Component {
  template({ name }) {
    return /* compiled template */
  }
}
```

### Conditional and List Compilation

- `{cond && <X />}` compiles into `<template>` markers with swap logic
- `.map()` with `key` props compiles into `applyListChanges` calls for efficient list updates

### Hot Module Replacement

The plugin injects HMR code that:

- Registers component instances at creation
- Unregisters them on disposal
- Updates instances with new prototypes when you edit a file
- Preserves component state across edits

### TypeScript Integration

Gea provides JSX type-checking via TypeScript's `jsxImportSource` mechanism. When your `tsconfig.json` includes `"jsx": "react-jsx"` and `"jsxImportSource": "@geajs/core"`, editors get full prop autocompletion, type errors on invalid attributes, and hover types — without any framework-specific plugin.

The plugin also adds `gea-env.d.ts` to the `compilerOptions.types` array for additional type support.

### Virtual Module

The plugin provides `virtual:gea-reconcile` — an internal module used for keyed list reconciliation.

## Building a Component Library

A library of Gea components leaves `@geajs/core` to the application that uses it. Mark `@geajs/core` and its subpaths external in the library's build and list `@geajs/core` as a peer dependency:

```ts
// tsdown.config.ts
export default defineConfig({
  plugins: [geaPlugin()],
  deps: { neverBundle: ['@geajs/core', /^@geajs\/core\//] }
})
```

The compiled components then import the helpers they call from `@geajs/core/compiler-runtime`, by name, and the application's bundler resolves them to the one copy of the runtime that its own stores and components use. A library must not carry a copy of the runtime: a binding follows a value through the runtime that made it, so a second copy would not update when the application's state changes.

A library built this way needs a version of `@geajs/core` at least as new as the plugin that compiled it. State that in the peer range.
