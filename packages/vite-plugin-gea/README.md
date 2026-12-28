# @geajs/vite-plugin

[![npm version](https://badge.fury.io/js/%40geajs%2Fvite-plugin.svg)](https://www.npmjs.com/package/@geajs/vite-plugin)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](https://github.com/dashersw/gea/blob/master/LICENSE)

Vite plugin that powers [Gea](https://www.npmjs.com/package/@geajs/core)'s compile-time JSX transforms, reactive binding generation, event delegation wiring, and hot module replacement.

## Installation

```bash
npm install @geajs/core@^1.5.5
npm install -D @geajs/vite-plugin@^1.5.5 vite@^8
```

Upgrade the plugin and core together. The plugin generates imports from `@geajs/core/compiler-runtime` that require core 1.5.5 or later in the 1.x series. Projects that supply core through a Vite alias can omit the npm peer.

## Configuration

```ts
// vite.config.ts
import { defineConfig } from 'vite'
import { geaPlugin } from '@geajs/vite-plugin'

export default defineConfig({
  plugins: [geaPlugin()]
})
```

That's it. No configuration options are needed — the plugin handles everything automatically.

### `runtime`

Six parts of the store runtime are included in a build only when they are used: `observe` (`store.observe(path, handler)` on a compiled store), `collections` (a `Map`, `Set` or `Date` in a store), `frozen` (frozen or sealed objects, and keys defined with `Object.defineProperty`), `silent` (`store.silent(fn)`), `methods` (a method that changes or searches an array in a store, such as `push`, `splice`, `sort` or `indexOf`) and `keys` (`delete` of a key of an object in a store, and `Object.hasOwn`, `hasOwnProperty` or `Object.getOwnPropertyDescriptor` asked of one). The plugin adds a part for every module it compiles that names what the part is for. Pass `geaPlugin({ runtime: ['observe'] })`, or `runtime: 'all'`, when only code the plugin does not compile needs a part, such as a script loaded apart from the bundle or a dependency that receives your store. A page that needs a part its build left out throws an error that names the part and this option.

### Component libraries

Build a library of Gea components with `@geajs/core` and its subpaths external. The compiled components import the runtime helpers from `@geajs/core/compiler-runtime`, so the application supplies the one copy of the runtime. The library needs a `@geajs/core` at least as new as the plugin that compiled it.

## What It Does

### JSX to HTML String Compilation

The plugin transforms JSX in your `.jsx` and `.tsx` files into HTML template strings at build time. This means there is no `createElement` call at runtime — templates compile down to plain strings that are inserted into the DOM.

- `className` is automatically converted to `class`
- React-style event names are converted to Gea's lowercase attributes (`onClick` becomes `click`)
- Component tags are converted to kebab-case custom elements with `data-prop-*` attributes

### Reactive Binding Generation

The plugin analyzes which state paths your template reads (e.g., `counterStore.count`) and generates `observe()` calls that surgically update only the DOM nodes that depend on changed state. No virtual DOM diffing required.

### Event Delegation Wiring

Event handlers declared in JSX (`click={fn}`, `input={fn}`, etc.) are compiled into an `events` getter that uses event delegation — a single global listener per event type on `document.body`, rather than individual listeners on each element.

### Function-to-Class Conversion

Function components are automatically converted to class components at build time. You write simple functions; the plugin handles the rest:

```jsx
// What you write
export default function Greeting({ name }) {
  return <h1>Hello, {name}!</h1>
}

// What the plugin produces (conceptually)
class Greeting extends Component {
  template({ name }) {
    return `<h1>Hello, ${name}!</h1>`
  }
}
```

### Conditional and List Rendering

- Conditional expressions (`cond && <X />`) are compiled into `<template>` markers with efficient swap logic
- `.map()` calls with `key` props are compiled into `applyListChanges` calls that handle adds, deletes, reorders, and swaps without touching unchanged items

### Hot Module Replacement

The plugin injects HMR support that preserves component state across edits. When you save a file, only the changed components are updated — no full page reload.

### TypeScript Setup

Gea provides JSX type-checking via TypeScript's `jsxImportSource`. When your `tsconfig.json` includes `"jsx": "react-jsx"` and `"jsxImportSource": "@geajs/core"`, editors get full prop autocompletion, type errors on invalid attributes, and hover types — without any framework-specific plugin. The plugin also adds `gea-env.d.ts` to the `compilerOptions.types` array for additional type support.

### Virtual Module

The plugin provides a `virtual:gea-reconcile` module used internally for keyed list reconciliation.

## Related Packages

- **[@geajs/core](https://www.npmjs.com/package/@geajs/core)** — Core framework
- **[@geajs/mobile](https://www.npmjs.com/package/@geajs/mobile)** — Mobile UI primitives
- **[create-gea](https://www.npmjs.com/package/create-gea)** — Project scaffolder

## License

[MIT](LICENSE) — Copyright (c) 2017-present Armagan Amcalar
