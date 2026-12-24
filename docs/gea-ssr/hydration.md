# Hydration

`hydrate` restores server state, mounts the compiled client component, and transfers any deferred content that arrived before the mount. The client creates fresh DOM nodes for the rest of the component.

## Import

```ts
import { hydrate } from '@geajs/ssr/client'
```

## Basic Usage

```ts
import App from './App'
import myStore from './store'

hydrate(App, document.getElementById('app'), {
  storeRegistry: { MyStore: myStore },
})
```

Throws if `element` is `null`.

## Hydration Sequence

1. Restore the registered stores from `window.__GEA_STATE__` before constructing the app.
2. Reset the component ID counter to match the server.
3. In development, save the server markup without the serialized state script.
4. Clear the container and call `render(element)` once to mount the client bindings and event listeners.
5. Move resolved deferred nodes into their matching placeholders. Later chunks fill the mounted placeholders as they arrive.

An empty container works too. The client mounts normally and skips the mismatch check.

If the entry script is `async` and runs before the app markup and its state have been parsed, `hydrate` returns and performs these steps once they have arrived. See [When Hydration Runs](streaming.md#when-hydration-runs).

## Store State Restoration

`restoreStoreState` reads from `window.__GEA_STATE__` (set by the server's `<script>` tag) and writes each property back to the matching store instance.

```ts
import { restoreStoreState } from '@geajs/ssr/client'

restoreStoreState(storeRegistry, {
  preserveNull: false,  // default
})
```

| Option | Type | Default | Description |
|---|---|---|---|
| `preserveNull` | `boolean` | `false` | If `true`, null values from SSR overwrite client-initialized values. By default, client values are preserved over SSR nulls. |

Properties that are skipped:
- Known internal store fields
- `constructor` and `__proto__`
- Read-only properties (caught silently)

The store registry key names must match between server and client:

```ts
// server.ts
storeRegistry: { TodoStore: todoStore }

// src/main.ts
storeRegistry: { TodoStore: todoStore }
```

## Dev-Mode Mismatch Detection

In development, `hydrate` compares the original server markup with the DOM produced by the client mount. When the two differ, the warning shows up to 200 characters from each side.

```
[gea-ssr] Hydration mismatch detected.
Server HTML: <div class="app"><h1>Hello</h1>...
Client HTML: <div class="app"><h1>World</h1>...
```

The comparison runs synchronously after deferred content is restored. It uses the mounted DOM, so the browser runs the component only once. Vite excludes this check from production builds.

The check compares what the two sides mean, not how they are spelled:

- Attribute order and whitespace are ignored.
- Inline styles are compared by their parsed value, so `color:red` and `color: red;` are equal. An empty `class` or `style` attribute counts as absent.
- Form values are read from the controls. The browser keeps the value of an `<input>`, `<textarea>` or `<select>` in a property, where the server writes it into the markup.
- Content streamed into a placeholder is left out. Those are the same nodes on both sides.

Common causes of mismatches:
- Store state differs between server and client initialization
- Components use `Date.now()`, `Math.random()`, or other non-deterministic values in `template()`
- Server and client see different environment variables
- A client guard redirects the page or reads a session from browser storage

## Options Reference

```ts
hydrate(App, element, {
  storeRegistry?: StoreRegistry,
})
```

## Recommendations

- Use `hydrate` on SSR pages to restore state and keep resolved streaming content.
- Keep store registries identical between server and client. Mismatched keys mean state won't restore.
- In Vite apps, use `import.meta.env.SSR` for server-only logic. The server renderer provides a DOM, so `typeof window` can report a browser on the server.
