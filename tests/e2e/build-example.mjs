// Builds the example in the working directory for production, every HTML
// page of it. With GEA_BUILT=1 the browser projects run on what this
// leaves: see playwright.config.ts.
import { readdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { build, resolveConfig } from 'vite'

const { root } = await resolveConfig({}, 'build')
const input = readdirSync(root)
  .filter((name) => name.endsWith('.html'))
  .map((name) => resolve(root, name))

await build({ logLevel: 'error', build: { rollupOptions: { input } } })
