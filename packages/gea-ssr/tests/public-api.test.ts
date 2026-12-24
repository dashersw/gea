import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'

const docs = fileURLToPath(new URL('../../../docs', import.meta.url))
const guides = [join(docs, 'ssr.md'), ...readdirSync(join(docs, 'gea-ssr')).map((name) => join(docs, 'gea-ssr', name))]

const entries: Record<string, string> = {
  '@geajs/ssr': '../src/index.ts',
  '@geajs/ssr/client': '../src/client.ts',
  '@geajs/ssr/node': '../src/node.ts',
  '@geajs/ssr/vite': '../src/vite.ts',
}

describe('@geajs/ssr public API', () => {
  it('exports every name the guides import', async () => {
    const missing: string[] = []
    let checked = 0
    for (const guide of guides) {
      const imports = readFileSync(guide, 'utf8').matchAll(/^import \{([^}]+)\} from '(@geajs\/ssr[^']*)'/gm)
      for (const [, names, specifier] of imports) {
        const entry = entries[specifier]
        if (!entry) {
          missing.push(`${guide}: ${specifier} is not an entry point of the package`)
          continue
        }
        const exported = await import(entry)
        for (const part of names.split(',')) {
          const name = part.trim().split(' as ')[0]
          if (!name) continue
          checked++
          if (!(name in exported)) missing.push(`${guide}: ${specifier} does not export ${name}`)
        }
      }
    }
    assert.deepEqual(missing, [])
    assert.ok(checked > 20, `only ${checked} imports were found in the guides`)
  })

  it('exposes the pieces handleRequest is built from', async () => {
    const ssr = await import('../src/index.ts')
    for (const name of [
      'handleRequest',
      'renderToString',
      'createSSRStream',
      'parseShell',
      'serializeStores',
      'serializeHead',
      'createServerRouter',
      'createSSRRouterState',
      'runWithSSRRouter',
      'resolveSSRRouter',
      'runInSSRContext',
      'escapeHtml',
    ] as const) {
      assert.equal(typeof ssr[name], 'function', name)
    }
  })
})
