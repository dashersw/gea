#!/usr/bin/env node
// How long the nine operations of the keyed js-framework-benchmark take in
// two builds of its Gea entry, side by side: script time in headless Chrome,
// one measured run after the warm-ups the benchmark does.
//
//   DUMPMIN=bench node --import tsx scripts/bundle-sizes.mjs bench \
//     | node scripts/op-times.mjs \
//     | ssh <machine> 'cd <folder> && OLD=<main.js to compare with> node --input-type=module -'
//
// <folder> has puppeteer-core in its node_modules. The bundle of the working
// tree travels inside the script, and nothing is written on the machine.
//
//   ... | node scripts/op-times.mjs --old <file> | ssh <machine> 'cd <folder> && node --input-type=module -'
//       The build to compare with is a file here, and travels too.
//
// Environment, where the script runs:
//   OLD=<file>     the build to compare with, unless it travelled inside the script
//   CHROME=<file>  the browser (default /usr/bin/google-chrome)
//   R=<n>          runs of each operation, each in a page of its own (default 10)
//   OPS=a,b        the operations to time (default all nine)
//   WARM=<n>       warm-up runs of select, swap, remove and update, in place of the benchmark's

import fs from 'node:fs'
import process from 'node:process'

/** Runs in the page: one operation, timed. */
async function inPage(name, warm, profile) {
  const $ = (s) => document.querySelector(s)
  const tb = () => document.getElementById('tbody')
  const settle = async (done) => {
    let s = 0
    while (!done() && s < 20) {
      await null
      s++
    }
    if (!done()) {
      await new Promise((r) => setTimeout(r, 0))
      if (!done()) throw new Error('did not settle ' + name)
    }
  }
  const click = (s) => $(s).click()
  const count = () => tb().childElementCount
  const time = async (act, done) => {
    if (profile) console.profile('op')
    const t0 = performance.now()
    act()
    await settle(done)
    const t = performance.now() - t0
    if (profile) console.profileEnd('op')
    return t
  }
  const run = async () => {
    click('#run')
    await settle(() => count() === 1000)
  }
  const clear = async () => {
    click('#clear')
    await settle(() => count() === 0)
  }
  const cycles = async () => {
    for (let i = 0; i < 5; i++) {
      await run()
      await clear()
    }
  }
  const id1 = () => tb().firstElementChild.firstElementChild.textContent
  const rest = () => new Promise((r) => setTimeout(r, 30))
  let t
  if (name === 'create') {
    await cycles()
    await rest()
    t = await time(
      () => click('#run'),
      () => count() === 1000,
    )
  }
  if (name === 'replace') {
    for (let i = 0; i < 5; i++) {
      const a = count() ? id1() : ''
      click('#run')
      await settle(() => count() === 1000 && id1() !== a)
    }
    await rest()
    const a = id1()
    t = await time(
      () => click('#run'),
      () => id1() !== a,
    )
  }
  if (name === 'update') {
    await run()
    const lab = () => tb().firstElementChild.children[1].textContent
    for (let i = 0; i < (warm || 3); i++) {
      const a = lab()
      click('#update')
      await settle(() => lab() !== a)
    }
    await rest()
    const a = lab()
    t = await time(
      () => click('#update'),
      () => lab() !== a,
    )
  }
  if (name === 'select') {
    await run()
    for (let i = 0; i < (warm || 5); i++) {
      const tr = tb().children[5 + (i % 900)]
      tr.children[1].firstElementChild.click()
      await settle(() => tr.className === 'danger')
    }
    await rest()
    const tr = tb().children[1]
    t = await time(
      () => tr.children[1].firstElementChild.click(),
      () => tr.className === 'danger',
    )
  }
  if (name === 'swap') {
    await run()
    for (let i = 0; i < (warm || 5); i++) {
      const a = tb().children[1]
      click('#swaprows')
      await settle(() => tb().children[1] !== a)
    }
    await rest()
    const a = tb().children[1]
    t = await time(
      () => click('#swaprows'),
      () => tb().children[1] !== a,
    )
  }
  if (name === 'remove') {
    await run()
    for (let i = 0; i < (warm || 5); i++) {
      const c = count()
      tb().children[10].children[2].firstElementChild.click()
      await settle(() => count() === c - 1)
    }
    await rest()
    const c = count()
    const tr = tb().children[3]
    t = await time(
      () => tr.children[2].firstElementChild.click(),
      () => count() === c - 1,
    )
  }
  if (name === 'create10k') {
    await cycles()
    await rest()
    t = await time(
      () => click('#runlots'),
      () => count() === 10000,
    )
  }
  if (name === 'append') {
    await cycles()
    await run()
    await rest()
    t = await time(
      () => click('#add'),
      () => count() === 2000,
    )
  }
  if (name === 'clear') {
    await cycles()
    await run()
    await rest()
    t = await time(
      () => click('#clear'),
      () => count() === 0,
    )
  }
  return { t, iso: crossOriginIsolated }
}

/** Runs where the browser is. */
async function measure(tree, page, old) {
  const fs = (await import('node:fs')).default
  const puppeteer = (await import('puppeteer-core')).default
  if (!old && !process.env.OLD) throw new Error('set OLD to the build to compare with')
  old ??= fs.readFileSync(process.env.OLD, 'utf8')
  console.log('bundles: old', Buffer.byteLength(old), 'B, working tree', Buffer.byteLength(tree), 'B')
  const browser = await puppeteer.launch({
    executablePath: process.env.CHROME || '/usr/bin/google-chrome',
    headless: true,
    args: ['--no-sandbox', '--disable-gpu'],
  })
  const html = '<!doctype html><html><head><meta charset=utf-8></head><body><div id=main></div></body></html>'
  // The page is isolated, so that its clock is fine enough to time one operation.
  const headers = { 'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Embedder-Policy': 'require-corp' }
  const all = 'create,replace,update,select,swap,remove,create10k,append,clear'
  const ops = (process.env.OPS || all).split(',')
  const warm = +process.env.WARM || 0
  const samples = {}
  // PROFILE=1: where the time of each operation goes, by function, from the browser's sampling profiler.
  const profile = !!process.env.PROFILE
  const spent = {}
  const add = (which, op, code, { nodes, timeDeltas, samples: ids }) => {
    const byId = new Map(nodes.map((node) => [node.id, node]))
    const lines = code.split('\n')
    const into = (spent[op] ??= { old: new Map(), tree: new Map() })[which]
    ids.forEach((id, i) => {
      const { functionName, lineNumber, columnNumber, url } = byId.get(id).callFrame
      const key = url.endsWith('bundle.js')
        ? `${functionName || '(anonymous)'}  ${(lines[lineNumber] ?? '').slice(columnNumber, columnNumber + 70).trim()}`
        : functionName || '(the page that measures)'
      into.set(key, (into.get(key) ?? 0) + timeDeltas[i])
    })
  }
  const one = async (which, code, op) => {
    const context = await (browser.createBrowserContext ?? browser.createIncognitoBrowserContext).call(browser)
    const tab = await context.newPage()
    await tab.setRequestInterception(true)
    tab.on('request', (request) => request.respond({ status: 200, contentType: 'text/html', headers, body: html }))
    await tab.goto('http://localhost:9321/')
    await tab.addScriptTag({ content: profile ? `${code}\n//# sourceURL=bundle.js` : code })
    if (profile) {
      const cdp = await tab.createCDPSession()
      await cdp.send('Profiler.enable')
      await cdp.send('Profiler.setSamplingInterval', { interval: +process.env.INTERVAL || 50 })
      cdp.on('Profiler.consoleProfileFinished', (event) => add(which, op, code, event.profile))
    }
    const result = await tab.evaluate(`(${page})(${JSON.stringify(op)}, ${warm}, ${profile})`)
    ;(samples[op] ??= { old: [], tree: [], iso: result.iso })[which].push(result.t)
    await context.close()
  }
  const R = +process.env.R || 10
  for (const op of ops) {
    for (let i = 0; i < R; i++) {
      for (const which of i % 2 ? ['tree', 'old'] : ['old', 'tree']) await one(which, which === 'old' ? old : tree, op)
    }
  }
  await browser.close()
  const median = (a) => {
    const s = [...a].sort((x, y) => x - y)
    return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2
  }
  const f = (x) => x.toFixed(3).padStart(10)
  console.log('isolated:', samples[ops[0]].iso, ' runs of each:', R, warm ? ` warm-ups: ${warm}` : '')
  console.log('operation   old min  tree min  ratio | old median tree median ratio   (ms)')
  for (const op of ops) {
    const o = samples[op].old
    const t = samples[op].tree
    const lo = Math.min(...o)
    const lt = Math.min(...t)
    console.log(
      op.padEnd(10),
      f(lo),
      f(lt),
      (lt / lo).toFixed(2).padStart(6),
      '|',
      f(median(o)),
      f(median(t)),
      (median(t) / median(o)).toFixed(2).padStart(6),
    )
  }
  if (profile) {
    for (const op of ops) {
      for (const which of ['old', 'tree']) {
        const rows = [...spent[op][which]].sort((a, b) => b[1] - a[1])
        const total = rows.reduce((sum, row) => sum + row[1], 0)
        console.log(`\n${op}, ${which}: ${(total / R / 1000).toFixed(3)} ms sampled in a run`)
        for (const [key, time] of rows.slice(0, +process.env.TOP || 14)) {
          console.log((time / R / 1000).toFixed(3).padStart(9), ' ', key.slice(0, 110))
        }
      }
    }
  }
  process.exit(0)
}

let input = ''
process.stdin.setEncoding('utf8')
process.stdin.on('data', (chunk) => (input += chunk))
process.stdin.on('end', () => {
  // `--whole`: the input is a bundle and nothing else, on however many lines.
  const bundle = process.argv.includes('--whole')
    ? input
    : input.split('\n').find((line) => line.startsWith('(function') || line.startsWith('!function'))
  if (!bundle)
    throw new Error('no bundle on the input: pipe DUMPMIN=bench of scripts/bundle-sizes.mjs into this script')
  const at = process.argv.indexOf('--old')
  const old = at < 0 ? undefined : fs.readFileSync(process.argv[at + 1], 'utf8').trim()
  const args = [bundle, inPage.toString(), old].map((arg) => JSON.stringify(arg) ?? 'undefined')
  process.stdout.write(`${measure.toString()}\nawait measure(${args.join(', ')})\n`)
})
