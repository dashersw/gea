---
"@geajs/ssr": minor
"@geajs/core": patch
"@geajs/vite-plugin": patch
---

### @geajs/ssr (minor)

- **A deferred chunk fills its placeholder**: the chunk becomes the placeholder's content and the placeholder element stays where the template put it, where it used to be replaced by the chunk. A component therefore still owns a placeholder it streams into: a conditional that hides it removes the streamed content too. A chunk whose HTML repeated the placeholder element should now return only its content.
- **An `async` entry script can hydrate during the stream**: `hydrate` waits for the app markup and its state when it runs before they have been parsed. The deferred queue is now created after the state script.
- **`context.nonce` and `streamTimeout`**: set `context.nonce` in `onBeforeRender` to put a CSP nonce on every inline script, and pass `streamTimeout` to `handleRequest` to change the 10 second limit for deferred chunks.
- **The low-level API is exported**: `renderToString`, `createSSRStream`, `parseShell`, `serializeStores`, `serializeHead`, `createServerRouter`, `createSSRRouterState`, `runWithSSRRouter`, `resolveSSRRouter` and `runInSSRContext` are available from `@geajs/ssr`, as the guides describe.
- **No false hydration mismatch warnings**: the development check reads form values from the controls, compares inline styles by their parsed value, treats an empty `class` or `style` as absent and leaves streamed placeholder content out.
- **`<select value={...}>` renders on the server**: the bound option is marked `selected` instead of the render failing.
- **A failed render releases what it mounted**: every component of a failed server render is disposed, and an error thrown by `dispose()` no longer replaces the render error.
- **`GeaComponentInstance` describes compiled components**: `render(container)` is required and `template()` is no longer part of the type.

### @geajs/core (patch)

- **A child that throws while mounting is disposed with its parent**: `mount()` and route hosts register the child before rendering it, so what its `created()` acquired is released.

### @geajs/vite-plugin (patch)

- **Compiled class children follow the same order**: a direct `<Child />` mount registers the child with its parent before rendering it.
