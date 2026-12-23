import { handleRequest } from '../../../packages/gea-ssr/src/handle-request'
import { renderToString } from '../../../packages/gea-ssr/src/render'
import { escapeHtml } from '../../../packages/gea-ssr/src/head'
import App, { routes } from './src/App'
import store from './src/store'

// Server-side side-channel for afterResponse hook verification
let lastAfterResponseRoute: string | null = null

export default handleRequest(App, {
  routes,
  storeRegistry: { AdvancedStore: store },

  async onBeforeRender(context) {
    const pathname = context.route
    if (pathname === '/') store.greeting = 'Hello from SSR'

    // Head management: set dynamic head tags for /head route
    if (pathname === '/head') {
      context.head = {
        title: 'Dynamic SSR Title',
        meta: [
          { name: 'description', content: 'Server-rendered meta description' },
          { property: 'og:title', content: 'OG Title from SSR' },
        ],
        link: [{ rel: 'canonical', href: 'https://example.com/head' }],
      }
    }

    if (pathname === '/deferred') {
      context.deferreds = [
        {
          id: 'deferred-fast',
          promise: new Promise<string>((resolve) =>
            setTimeout(() => resolve('<p class="resolved-fast">Fast data loaded!</p>'), 50),
          ),
        },
        {
          id: 'deferred-slow',
          promise: new Promise<string>((resolve) =>
            setTimeout(() => resolve('<p class="resolved-slow">Slow data loaded!</p>'), 200),
          ),
        },
        {
          id: 'deferred-fail',
          promise: new Promise<string>((_resolve, reject) =>
            setTimeout(() => reject(new Error('Deferred failed')), 100),
          ),
        },
      ]
    }

    // Error data: throw to test onError handler
    if (pathname === '/error-data') {
      throw new Error('Data loading failed')
    }
  },

  // Serialize the fallback state so the client never retries the broken route.
  onRenderError(error) {
    store.renderError = error.message
    return renderToString(App)
  },

  // Error handler for data-loading / routing errors
  onError(error, _request) {
    const digest = 'digest' in error ? String(error.digest) : 'unknown'
    return new Response(
      `<html><body><div class="data-error"><h1>Data Error</h1><p class="error-message">${escapeHtml(error.message)}</p><p class="error-digest">${escapeHtml(digest)}</p></div></body></html>`,
      { status: 500, headers: { 'Content-Type': 'text/html' } },
    )
  },

  // After-response hook: records route to side-channel
  async afterResponse(context) {
    lastAfterResponseRoute = context.route
  },
})

// Expose side-channel for test verification
export { lastAfterResponseRoute }
