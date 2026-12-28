# @geajs/ssr

## 1.1.1

### Patch Changes

- Merge the text nodes the server's parser leaves on each side of a character reference (`a &amp; b`), as a browser does. A compiled template finds its nodes by position, so a binding after such text was attached to the wrong node on the server.

## 1.1.0

### Minor Changes

- **A deferred chunk fills its placeholder**: the chunk becomes the placeholder's content and the placeholder element stays where the template put it, where it used to be replaced by the chunk. A component therefore still owns a placeholder it streams into: a conditional that hides it removes the streamed content too. A chunk whose HTML repeated the placeholder element should now return only its content.
- **An `async` entry script can hydrate during the stream**: `hydrate` waits for the app markup and its state when it runs before they have been parsed. The deferred queue is now created after the state script.
- **`context.nonce` and `streamTimeout`**: set `context.nonce` in `onBeforeRender` to put a CSP nonce on every inline script, and pass `streamTimeout` to `handleRequest` to change the 10 second limit for deferred chunks.
- **The low-level API is exported**: `renderToString`, `createSSRStream`, `parseShell`, `serializeStores`, `serializeHead`, `createServerRouter`, `createSSRRouterState`, `runWithSSRRouter`, `resolveSSRRouter` and `runInSSRContext` are available from `@geajs/ssr`, as the guides describe.
- **No false hydration mismatch warnings**: the development check reads form values from the controls, compares inline styles by their parsed value, treats an empty `class` or `style` as absent and leaves streamed placeholder content out.
- **`<select value={...}>` renders on the server**: the bound option is marked `selected` instead of the render failing.
- **A failed render releases what it mounted**: every component of a failed server render is disposed, and an error thrown by `dispose()` no longer replaces the render error. Children that throw while mounting are released with `@geajs/core` 1.5.4 or later.
- **`GeaComponentInstance` describes compiled components**: `render(container)` is required and `template()` is no longer part of the type.

## 1.0.4

### Patch Changes

- [`79acc51`](https://github.com/dashersw/gea/commit/79acc5191a7e8d58557cd88376623f06bb98b7d3) Thanks [@dashersw](https://github.com/dashersw)! - Fix `@geajs/ssr` build after the layout-chain router update: the no-routes fallback in `handleRequest` now includes `layouts: []` and `queryModes: new Map()` so it satisfies `ServerRouteResult` and `tsup` DTS generation succeeds.

## 1.0.3

### Patch Changes

- [#74](https://github.com/dashersw/gea/pull/74) [`5d22388`](https://github.com/dashersw/gea/commit/5d22388c223fca35ee4bd00dc4834d03c8c40305) Thanks [@murerkinn](https://github.com/murerkinn)! - ### @geajs/ssr (patch)
  - **Render router layouts in SSR HTML**: `createServerRouter` now walks route groups to collect the `layout` chain (outermost → innermost) and captures `queryModes` metadata; `createSSRRouterState.getComponentAtDepth(depth)` mirrors the client `Router` — returning layouts at `depth < layoutCount` (with `page`/`route`/`params` props, plus `activeKey`/`keys`/`navigate` for query-mode depths) and the leaf at `depth === layoutCount`. Before this, SSR mounted the leaf component directly into `RouterView`'s host div and layouts only appeared after client hydration. The `RouteGroup` SSR type gains `layout` and `mode` fields to match the route shape the router config actually supports; `RouteGroup.component` is kept for backward compatibility but treated as an alias for `layout`.

- [`1fbec20`](https://github.com/dashersw/gea/commit/1fbec205b7ae061abd24e923c15a525830f63f1f) Thanks [@dashersw](https://github.com/dashersw)! - ### @geajs/ssr (patch)
  - **Vite plugin no longer pulls `@geajs/core` into config-load**: extracted Node-side request/response helpers (`flattenHeaders`, `copyHeadersToNodeResponse`, `pipeToNodeResponse`, `NodeResponseWriter`) into a new `node-stream` module. `vite.ts` now imports from there instead of through `./types` / `./node`, so loading the SSR Vite plugin no longer transitively requires `@geajs/core`'s built `dist/`. Fresh clones can run e2e tests for SSR examples without a prior `npm run build`. Public API (`flattenHeaders`, `NodeResponseWriter`, `pipeToNodeResponse`) is preserved via re-exports.

## 1.0.2

### Patch Changes

- [`482eb6b`](https://github.com/dashersw/gea/commit/482eb6b87483d44977e56a03cd5f0e8240355f4a) Thanks [@dashersw](https://github.com/dashersw)! - Fix list reconciliation when stripping duplicate map output: walk to a keyed list ancestor so Card roots under keyed ProductCard rows strip correctly, while static compiled siblings (for example CommentCreate) remain. Improve DOM recovery of keyed rows from element hosts. Align store getter analysis, events, and SSR proxy serialization with the store naming refactor.

- [`20fe43c`](https://github.com/dashersw/gea/commit/20fe43c8cf86af3b47b5fd0bea36b0fb22cc85c5) Thanks [@dashersw](https://github.com/dashersw)! - Migrate Component and UI internals from string keys to Symbol keys for cleaner separation of engine state and user data. Update docs, README package tables, and examples list. Remove unused imports in vite-plugin.

## 1.0.1

### Patch Changes

- [`30c609b`](https://github.com/dashersw/gea/commit/30c609b1f101082fb297d4bac9b75297024f2214) Thanks [@dashersw](https://github.com/dashersw)! - Move the SSR root Store proxy handler from `@geajs/core` into `@geajs/ssr`, wired via `Store._rootProxyHandlerFactory`. Export `rootGetValue`, `rootSetValue`, and `rootDeleteProperty` for composition. Replace `Store._ssrOverlayResolver` and `Store._ssrDeleted` with the factory and `SSR_DELETED` from `@geajs/ssr`. Smaller browser bundles; SSR tests live under `@geajs/ssr`.
