# Streaming

`@geajs/ssr` sends the page shell and app markup first. An inline script replaces each placeholder as its content arrives, even while the client bundle is still loading.

## Default Streaming (via handleRequest)

When you use `handleRequest`, streaming is automatic. The response is a `ReadableStream` with this chunk sequence:

1. **Shell** — HTML up to the app element, with injected `<head>` tags (flushed immediately)
2. **App HTML** — rendered component output
3. **State** — `<script>window.__GEA_STATE__={...}</script>` + closing HTML tags
4. **Deferreds** — one `<script>` per resolved deferred chunk (streamed individually as they resolve)

## Deferred Streaming

Stream content that resolves after the initial HTML. The browser shows the page immediately — deferred chunks replace placeholders as they resolve.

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

Give each placeholder a unique ID and render it on both server and client. Early replacements appear immediately. During hydration Gea moves those same nodes into the newly mounted slots, preserving edits made before the app loaded. Later chunks replace the live slots directly. A rejected or timed-out promise leaves its fallback in place.

Deferred values contain HTML. Escape any untrusted text with `escapeHtml` from `@geajs/ssr` before inserting it into a chunk.

### DeferredChunk

```ts
interface DeferredChunk {
  id: string              // Element ID to replace
  promise: Promise<string> // Resolves to HTML content
}
```

### Stream Timeout

Deferreds time out after 10 seconds by default. Timed-out deferreds are silently skipped — the fallback HTML remains.

### CSP Nonce

If your Content Security Policy requires script nonces, pass `nonce` to `createSSRStream`. It is added as a `nonce` attribute to all inline `<script>` tags — both the state injection script and deferred replacement scripts.

## Low-Level API: `createSSRStream`

The following example shows how the SSR package builds the response internally. Applications use `context.deferreds` through `handleRequest`.

```ts
import { createSSRStream } from './stream'
import { renderToString } from './render'
import { parseShell } from './shell'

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
import { renderToString } from './render'

const html = renderToString(App, props, {
  onRenderError: () => '<p>Unable to render this page.</p>',
})
```

The server resets the ID counter, instantiates the component, installs its props and calls `render(container)` in a temporary DOM. It serializes the result and disposes the instance. If rendering fails, `onRenderError` can provide fallback HTML.

## Helper: `parseShell`

```ts
import { parseShell } from './shell'

const { before, after, headEnd } = parseShell(indexHtml, 'app')
```

Splits `index.html` at the app element. Returns the HTML before the element, after the element, and the character position of `</head>` for head injection. Throws if the element is not found.

## Recommendations

- Use `context.deferreds` through `handleRequest` for most use cases. The low-level `createSSRStream` is for custom pipelines.
- Keep deferred content independent. Each deferred resolves on its own — one slow promise doesn't block others.
- Set realistic timeouts. A 10-second default is generous. For critical content, lower it. For truly optional content, the default is fine.
- Don't defer above-the-fold content. The initial HTML should contain everything the user sees on first paint. Defer below-the-fold or supplementary data.
