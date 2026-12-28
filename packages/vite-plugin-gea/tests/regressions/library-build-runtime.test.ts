import assert from 'node:assert/strict'
import path from 'node:path'
import { describe, it } from 'node:test'
import { fileURLToPath } from 'node:url'
import { build, type Plugin } from 'vite'
import { geaPlugin } from '../../src/index.ts'

// A component library is built with @geajs/core left to the application. The
// runtime its compiled templates call is left to the application as well: a
// binding notes what it reads in the runtime that made the stores and
// components of the page, so a copy of the runtime inside the library would
// follow nothing they do. `{this.text || props.fallback}` in such a library
// stayed as first drawn.

// The module of the build is given from here: nothing is on disk.
const DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '__library_build__')
const ENTRY = path.join(DIR, 'Label.tsx')

const LABEL = `import { Component } from '@geajs/core'
export default class Label extends Component {
  text = ''
  template(props) {
    return <b>{this.text || props.fallback || 'none'}</b>
  }
}
`

async function library(): Promise<string> {
  const inMemory: Plugin = {
    name: 'in-memory',
    enforce: 'pre',
    resolveId(id) {
      if (id === ENTRY) return id
    },
    load(id) {
      if (id === ENTRY) return LABEL
    },
  }
  const out = await build({
    configFile: false,
    logLevel: 'silent',
    root: path.dirname(DIR),
    publicDir: false,
    plugins: [inMemory, geaPlugin()],
    build: {
      write: false,
      minify: false,
      lib: { entry: ENTRY, formats: ['es'], fileName: () => 'label.js' },
      rollupOptions: { external: ['@geajs/core', /^@geajs\/core\//] },
    },
  })
  const chunks = (Array.isArray(out) ? out[0] : (out as { output: unknown[] })).output as { code?: string }[]
  return chunks.map((chunk) => chunk.code ?? '').join('\n')
}

describe('a library built with @geajs/core left to the application', () => {
  it('imports the runtime from the core of the application, by name', async () => {
    const code = await library()
    const imports = code.match(/import \{([^}]*)\} from "@geajs\/core\/compiler-runtime"/)
    assert.ok(imports, 'the helpers of the runtime are imported from @geajs/core/compiler-runtime')
    assert.match(imports[1], /\breactive\w+/)
    // Each helper by its name: the application's build drops the ones no module names.
    assert.doesNotMatch(code, /import \* as \w+ from "@geajs\/core\/compiler-runtime"/)
    // No file of the runtime is inside the library.
    assert.doesNotMatch(code, /runtime\/(slots|kept|values|with-tracking)\.ts/)
    assert.doesNotMatch(code, /virtual:gea-compiler-runtime/)
  })
})
