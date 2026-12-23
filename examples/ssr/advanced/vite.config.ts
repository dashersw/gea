import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { defineConfig, type Plugin } from 'vite'
import { geaCoreAliases } from '../../shared/vite-config-base'
import { geaPlugin } from '../../../packages/vite-plugin-gea/src/index.ts'
import { geaSSR } from '../../../packages/gea-ssr/src/vite.ts'

const __dirname = dirname(fileURLToPath(import.meta.url))

function devMiddleware(): Plugin {
  return {
    name: 'dev-middleware',
    configureServer(server) {
      // Debug endpoint: read afterResponse side-channel
      server.middlewares.use('/_debug/last-hook', async (_req, res) => {
        try {
          const mod = await server.ssrLoadModule('./server.ts')
          res.setHeader('Content-Type', 'application/json')
          res.end(JSON.stringify({ route: mod.lastAfterResponseRoute }))
        } catch {
          res.statusCode = 500
          res.end('{}')
        }
      })
      // Debug endpoint: settle the deferred that `/toggle?hold=1` holds back
      server.middlewares.use('/_debug/release', async (_req, res) => {
        const mod = await server.ssrLoadModule('./server.ts')
        res.setHeader('Content-Type', 'application/json')
        res.end(JSON.stringify({ released: mod.releaseHeldDeferred() }))
      })
    },
  }
}

export default defineConfig({
  root: __dirname,
  plugins: [devMiddleware(), geaPlugin(), geaSSR()],
  resolve: {
    alias: [...geaCoreAliases(resolve(__dirname, '../../../packages'))],
  },
  server: { port: 5196 },
})
