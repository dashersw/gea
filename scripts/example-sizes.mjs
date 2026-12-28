#!/usr/bin/env node
// The size of every example application, built the way the example builds
// itself, with the packages of this repository and with a published version
// of them side by side.
//
//   npm run build
//   GEA_BUILT=1 node --import tsx scripts/example-sizes.mjs --against <folder> [example...]
//
// `GEA_BUILT=1` makes the examples take `@geajs/core` and `@geajs/ui` from
// the built packages, as an application that installed them does: build
// them first. Without `--against` only this repository is measured.
//
// <folder> holds the published packages: a `package.json` and what
// `npm install @geajs/core@<version> @geajs/vite-plugin@<version> @geajs/ui@<version>
// @geajs/mobile@<version> vite tailwindcss @tailwindcss/vite` left beside it.
// An example is built a second time with the plugin from that folder, and
// every `@geajs/*` import resolved from it. What those packages import in
// turn is resolved from this repository, so that everything that is not Gea
// is the same code on both sides.
//
// Counted: the JavaScript of the build, every chunk, as the minifier left
// it, and that compressed. Nothing is written.

import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { build, loadConfigFromFile } from 'vite'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const args = process.argv.slice(2)
const at = args.indexOf('--against')
const STAGE = at < 0 ? null : path.resolve(args.splice(at, 2)[1])

// Every example with a build of its own. The pages without a build load the
// files of the core package as they are: see `bundle-sizes.mjs`.
const all = fs
  .readdirSync(path.join(ROOT, 'examples'))
  .filter((name) => fs.existsSync(path.join(ROOT, 'examples', name, 'vite.config.ts')))
const names = args.length ? args : all

let published
if (STAGE) {
  published = (await import(pathToFileURL(path.join(STAGE, 'node_modules/@geajs/vite-plugin/dist/index.mjs')).href))
    .geaPlugin
}

// `@geajs/*` comes from the folder of published packages. The importer has
// to be a file that is there: with one that is not, the import is resolved
// from the example, and gives the packages of this repository.
const fromStage = {
  name: 'published-packages',
  enforce: 'pre',
  async resolveId(id, importer, options) {
    if (id.startsWith('@geajs/')) {
      return this.resolve(id, path.join(STAGE, 'package.json'), { ...options, skipSelf: true })
    }
    // What a published package imports that is not Gea: the copy this
    // repository has. A style sheet finds its own imports.
    if (importer && importer.startsWith(STAGE) && !/\.css(\?|$)/.test(importer) && /^[a-z@]/i.test(id)) {
      return this.resolve(id, path.join(ROOT, 'packages/gea-ui/package.json'), { ...options, skipSelf: true })
    }
  },
}

async function sizes(name, stage) {
  const file = path.join(ROOT, 'examples', name, 'vite.config.ts')
  const loaded = await loadConfigFromFile({ command: 'build', mode: 'production' }, file)
  const config = loaded.config
  const root = config.root ?? path.dirname(file)
  const input = fs
    .readdirSync(root)
    .filter((entry) => entry.endsWith('.html'))
    .map((entry) => path.join(root, entry))
  let plugins = (config.plugins ?? []).flat(Infinity).filter(Boolean)
  // A page with no build loads the files of the core package as they are.
  if (!plugins.some((plugin) => plugin.name === 'gea-plugin')) return null
  // How many modules of the build came from the folder: none means that the
  // published packages were not used at all.
  let taken = 0
  if (stage) {
    plugins = [
      fromStage,
      { name: 'count', load: (id) => void (id.startsWith(STAGE) && taken++) },
      ...plugins.map((plugin) => (plugin.name === 'gea-plugin' ? published() : plugin)),
    ]
  }
  const out = await build({
    ...config,
    plugins,
    configFile: false,
    logLevel: 'silent',
    build: { ...config.build, write: false, rollupOptions: { ...config.build?.rollupOptions, input } },
  })
  let code = ''
  for (const result of [out].flat()) {
    for (const chunk of result.output) if (chunk.type === 'chunk') code += chunk.code
  }
  // `bare`: no module of the published packages is in the build. The
  // application compiles to code that needs none of the runtime.
  const bare = !!stage && !taken
  return [code.length, zlib.brotliCompressSync(code).length, zlib.gzipSync(code, { level: 9 }).length, bare]
}

const pad = (value, width) => String(value).padStart(width)
const ratio = (a, b) => (b ? (a / b).toFixed(3) : '-')

console.log(
  STAGE
    ? 'example                published: min  brotli    gzip |   tree: min  brotli    gzip | tree / published: min brotli'
    : 'example                     tree: min  brotli    gzip',
)
for (const name of names) {
  try {
    const tree = await sizes(name)
    if (!tree) {
      console.log(`${name.padEnd(22)} no build of its own: the page loads gea-runtime.js`)
      continue
    }
    if (!STAGE) {
      console.log(`${name.padEnd(22)} ${pad(tree[0], 14)} ${pad(tree[1], 7)} ${pad(tree[2], 7)}`)
      continue
    }
    const old = await sizes(name, true)
    console.log(
      `${name.padEnd(22)} ${pad(old[0], 14)} ${pad(old[1], 7)} ${pad(old[2], 7)} | ${pad(tree[0], 11)} ${pad(tree[1], 7)} ${pad(tree[2], 7)} | ${pad(ratio(tree[0], old[0]), 21)} ${pad(ratio(tree[1], old[1]), 6)}${old[3] ? '  (needs nothing of the runtime)' : ''}`,
    )
  } catch (error) {
    console.log(`${name.padEnd(22)} failed: ${String(error?.message ?? error).split('\n')[0]}`)
  }
}
