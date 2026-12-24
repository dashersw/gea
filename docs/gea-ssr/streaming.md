# Streaming

`@geajs/ssr` sends the page shell and app markup first. An inline script fills each placeholder as its content arrives, even while the client bundle is still loading.

## Default Streaming (via handleRequest)

When you use `handleRequest`, streaming is automatic. The response is a `ReadableStream` with this chunk sequence:

1. **Shell** — HTML up to the app element, with injected `<head>` tags (flushed immediately)
2. **App HTML** — rendered component output
3. **State** — `<script>window.__GEA_STATE__={...}</script>`, the queue for deferred chunks when there are any, and the closing HTML tags
4. **Deferreds** — one `<script>` per resolved deferred chunk (streamed individually as they resolve)

## Deferred Streaming

Stream content that resolves after the initial HTML. The browser shows the page immediately — deferred chunks fill their placeholders as they resolve.

Set `context.deferreds` in `onBeforeRender`:

```ts
async onBeforeRender(context) {
  context.deferreds = [
    {
      id: 'slow-data',
      promise: fetchSlowData().then(data =>
        `<div class="loaded">${data}</div>`
      ),
    },
    {
      id: 'recommendations',
      promise: fetchRecommendations().then(items =>
        items.map(i => `<li>${i.name}</li>`).join('')
      ),
    },
  ]
}
```

In your component, render placeholders with matching `id` attributes:

```jsx
template() {
  return (
    <div>
      <h1>Dashboard</h1>
      <div id="slow-data">Loading...</div>
      <ul id="recommendations"><li>Loading...</li></ul>
    </div>
  )
}
```

Give each placeholder a unique ID and render it on both server and client.

A chunk becomes the placeholder's content. The element itself stays where your template put it, with its attributes, and the fallback inside it is replaced. In the example above the `<ul id="recommendations">` remains and receives the `<li>` rows. Your component therefore still owns the placeholder: a conditional that hides it removes the streamed content with it.

Chunks that arrive before the client has mounted appear immediately. During hydration Gea moves those same nodes into the placeholders the client created, preserving edits made before the app loaded. Later chunks fill the mounted placeholders directly. A rejected or timed-out promise leaves its fallback in place.

A chunk is delivered once. If its placeholder is not in the page when it arrives (a conditional that is off), the chunk is dropped, and a placeholder your app creates again later starts from its fallback. Put data that has to outlive the placeholder in a store.

Deferred values contain HTML. Escape any untrusted text with `escapeHtml` from `@geajs/ssr` before inserting it into a chunk.

### DeferredChunk

```ts
interface DeferredChunk {
  id: string              // ID of the placeholder element to fill
  promise: Promise<string> // Resolves to HTML content
}
```

### When Hydration Runs

A module script runs after the whole document has been parsed, and a streamed document is not finished until its last deferred chunk has arrived. With a plain `<script type="module">` the page is visible while it streams, but it becomes interactive only at the end.

Add `async` to hydrate as soon as the entry has loaded:

```html
<script type="module" async src="./src/main.ts"></script>
```

`hydrate` waits for the app markup and its state when the entry runs before they have arrived, so starting early is safe. Chunks that arrive after the mount fill the live placeholders. The root element has to be in the document when the entry looks it up. It is part of the shell, which is sent in one piece with the `<head>` that loads the entry.

### Stream Timeout

Deferreds time out after 10 seconds by default. Timed-out deferreds are silently skipped — the fallback HTML remains. Set `streamTimeout` (milliseconds) to change the limit:

```ts
export default handleRequest(App, {
  streamTimeout: 3000,
})
```

### CSP Nonce

If your Content Security Policy requires script nonces, set `context.nonce` in `onBeforeRender` to the value this response's `Content-Security-Policy` header carries. It is added as a `nonce` attribute to every inline `<script>` of the response: the state, the deferred queue and each chunk.

```ts
onBeforeRender(context) {
  context.nonce = nonceFor(context.request)
}
```

## Low-Level API: `createSSRStream`

`handleRequest` is built from the functions below. Use them directly for a custom pipeline. Applications normally use `context.deferreds` through `handleRequest`.

```ts
import { createSSRStream, parseShell, renderToString } from '@geajs/ssr'

const shell = parseShell(indexHtml, 'app')
const appHtml = renderToString(App)

const stream = createSSRStream({
  shellBefore: shell.before,
  shellAfter: shell.after,
  headHtml: '<title>My Page</title>',
  headEnd: shell.headEnd,
  render: async () => ({ appHtml, stateJson: '{}' }),
  deferreds: [
    { id: 'slow', promise: fetchSlow().then(html => html) },
  ],
  streamTimeout: 5000,
  nonce: 'abc123',
})

return new Response(stream, {
  headers: { 'Content-Type': 'text/html; charset=utf-8' },
})
```

### Options

| Option | Type | Default | Description |
|---|---|---|---|
| `shellBefore` | `string` | required | HTML before the app element |
| `shellAfter` | `string` | required | HTML after the app element |
| `headHtml` | `string` | `undefined` | Tags to inject before `</head>` |
| `headEnd` | `number` | `undefined` | Character position of `</head>` in `shellBefore` |
| `render` | `() => Promise<{ appHtml, stateJson }>` | required | Async render function |
| `deferreds` | `DeferredChunk[]` | `undefined` | Deferred chunks to stream |
| `streamTimeout` | `number` | `10_000` | Milliseconds before deferreds time out |
| `nonce` | `string` | `undefined` | CSP nonce for inline scripts |

Returns `ReadableStream<Uint8Array>`.

## Helper: `renderToString`

```ts
import { renderToString } from '@geajs/ssr'

const html = renderToString(App, props, {
  onRenderError: () => '<p>Unable to render this page.</p>',
})
```

The server resets the ID counter, instantiates the component, installs its props and calls `render(container)` in a temporary DOM. It serializes the result and disposes the instance. If rendering fails, every component the render had mounted is disposed, and `onRenderError` can provide fallback HTML.

A component that reads `router` or a store needs the per-request contexts around this call. See [Server-Side Routing](server-routing.md) and [Store Isolation](store-isolation.md).

## Helper: `parseShell`

```ts
import { parseShell } from '@geajs/ssr'

const { before, after, headEnd } = parseShell(indexHtml, 'app')
```

Splits `index.html` at the app element. Returns the HTML before the element, after the element, and the character position of `</head>` for head injection. Throws if the element is not found.

## Recommendations

- Use `context.deferreds` through `handleRequest` for most use cases. The low-level `createSSRStream` is for custom pipelines.
- Keep deferred content independent. Each deferred resolves on its own — one slow promise doesn't block others.
- Set realistic timeouts. A 10-second default is generous. For critical content, lower it. For truly optional content, the default is fine.
- Don't defer above-the-fold content. The initial HTML should contain everything the user sees on first paint. Defer below-the-fold or supplementary data.
