# Handle Request

`handleRequest` is the main SSR entry point. It takes a root component and options, returns an async handler that accepts a Fetch `Request` and produces a streaming `Response`.

## Import

```ts
import { handleRequest } from '@geajs/ssr'
```

## Basic Usage

```ts
import App from './src/App'
import myStore from './src/store'

export default handleRequest(App, {
  storeRegistry: { MyStore: myStore },
})
```

The returned handler signature:

```ts
(request: Request, context?: { indexHtml?: string }) => Promise<Response>
```

## Routing

Share the same route map between the server handler and the client. A JSX `RouterView` renders the matched page and its layouts on both.

```tsx
// src/App.tsx
import { Component } from '@geajs/core'
import { router, RouterView } from '@geajs/core/router'
import HomePage from './pages/HomePage'
import UserPage from './pages/UserPage'
import NotFoundPage from './pages/NotFoundPage'

export const routes = {
  '/': HomePage,
  '/users/:id': UserPage,
  '*': NotFoundPage,
}

export default class App extends Component {
  template() {
    return <RouterView router={router} routes={routes} />
  }
}
```

```ts
// server.ts
import { handleRequest } from '@geajs/ssr'
import App, { routes } from './src/App'

export default handleRequest(App, { routes })
```

Use JSX to compose route components. Gea compiles `template()` into a DOM builder, so calling a child’s `template()` directly can fail at runtime.

Unmatched routes return `404`. Matched routes return `200`.

### Pattern Reference

| Pattern | Example URL | Params |
|---|---|---|
| `/about` | `/about` | `{}` |
| `/users/:id` | `/users/42` | `{ id: '42' }` |
| `/users/:userId/posts/:postId` | `/users/7/posts/99` | `{ userId: '7', postId: '99' }` |
| `*` | `/anything` | `{}` |

Named parameters (`:param`) match a single path segment. Parameter values are URI-decoded. Wildcards (`*`) match any path not matched by other routes.

### Route Guards

Client guards can return `true` to allow navigation or a path to redirect. `handleRequest` skips these guards on the server because they can depend on browser state. Check access on the server before rendering protected data.

```ts
routes: {
  '/dashboard': {
    component: DashboardPage,
    guard: () => isAuthenticated() || '/login',
    children: {
      '/settings': SettingsPage,
    },
  },
}
```

During hydration a client guard can redirect a signed-out visitor even when the server returned a 404 page. Test the HTTP response and the final browser URL separately.

### Redirects

A string route target triggers a server redirect with a `302` status and a `Location` header.

```ts
routes: {
  '/old-path': '/new-path',
}
```

## Data Loading

`onBeforeRender` runs before rendering. Use it to populate stores with server-side data.

```ts
export default handleRequest(App, {
  storeRegistry: { TodoStore: todoStore },

  async onBeforeRender(context) {
    const data = await fetch(`https://api.example.com/todos`)
    todoStore.todos = await data.json()
  },
})
```

### SSRContext

The `context` object passed to `onBeforeRender` and `afterResponse`:

| Property | Type | Description |
|---|---|---|
| `request` | `Request` | The incoming Fetch API request |
| `params` | `Record<string, string>` | Route params (`:id`) |
| `query` | `Record<string, string \| string[]>` | Query string values |
| `hash` | `string` | URL hash |
| `route` | `string` | Matched route pattern |
| `head` | `HeadConfig` | Set to inject `<head>` tags |
| `deferreds` | `DeferredChunk[]` | Set to stream deferred content |
| `nonce` | `string` | Set to put a CSP nonce on every inline script of the response |

## Head Management

Set `context.head` in `onBeforeRender` to inject tags before `</head>`:

```ts
async onBeforeRender(context) {
  context.head = {
    title: 'My Page Title',
    meta: [
      { name: 'description', content: 'Page description' },
      { property: 'og:title', content: 'OG Title' },
    ],
    link: [
      { rel: 'canonical', href: 'https://example.com/page' },
    ],
  }
}
```

All attribute values are HTML-escaped.

## Error Handling

Two error paths, two handlers.

### Render Errors

If a component throws while mounting, `onRenderError` can provide fallback HTML.

```ts
import { escapeHtml, handleRequest } from '@geajs/ssr'

export default handleRequest(App, {
  onRenderError(error) {
    return `<div class="error">${escapeHtml(error.message)}</div>`
  },
})
```

Every component the failed render had mounted is disposed first, so what a page acquired in `created()` is released. The fallback replaces the app HTML and the response keeps its original status. If the client would hit the same error, record a safe error state in a registered store and render a fallback branch in the root component. The Advanced SSR example uses this pattern so hydration keeps the fallback visible.

### Data/Routing Errors

Thrown in `onBeforeRender` or during routing. You control the full response:

```ts
export default handleRequest(App, {
  onError(error, request) {
    return new Response(`<html><body>Error: ${error.message}</body></html>`, {
      status: 500,
      headers: { 'Content-Type': 'text/html' },
    })
  },
})
```

Errors get a deterministic digest (`gea-[hash]`) attached as `error.digest`. If `onError` is not provided, a plain `500 Internal Server Error` is returned.

## After-Response Hook

Runs after the full response has been streamed. Does not fire on errors.

```ts
export default handleRequest(App, {
  async afterResponse(context) {
    await analytics.track('page_view', { route: context.route })
  },
})
```

## Options Reference

```ts
handleRequest(App, {
  routes?: RouteMap,
  storeRegistry?: StoreRegistry,
  indexHtml?: string,
  shell?: { appElementId?: string },
  onBeforeRender?: (context: SSRContext) => Promise<void> | void,
  onRenderError?: (error: Error) => string,
  onError?: (error: Error, request: Request) => Response | Promise<Response>,
  afterResponse?: (context: SSRContext) => Promise<void> | void,
  streamTimeout?: number, // milliseconds a deferred chunk may take, default 10_000
})
```

Returns `(request: Request, context?: { indexHtml?: string }) => Promise<Response>`.

## Recommendations

- Always include a `'*'` catch-all route. Without it, unmatched URLs produce no component output.
- Put data fetching in `onBeforeRender`, not in component `created()` hooks. Components should render synchronously from store state.
- Use `onRenderError` for graceful degradation. Without it, render errors bubble up to `onError` and produce a full error page.
- Keep guards simple. A guard should check a condition and return. Async work belongs in stores, triggered from `onBeforeRender`.
