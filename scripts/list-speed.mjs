#!/usr/bin/env node
// How long a page with many lists takes to be brought up to date, built with
// the working tree and with a published version.
//
//   node scripts/list-speed.mjs --against <folder> [--rounds <n>] [app ...]
//
// <folder> has @geajs/core, @geajs/vite-plugin and vite in its node_modules:
// the published version to compare with. An application is named as in
// `bundle-sizes.mjs`: speed-<component|element>-<lists>x<rows>.
//
// Each round opens a new page for each of the two, in turn, and runs the
// methods of the store twice over: the first pass is code that never ran,
// the second is code that ran once. What is timed is the method and the
// update of the page that follows it: the script. The layout of the page
// after it is timed apart, and is the same work for both. The medians of
// the rounds are printed, and the two pages are compared after every step:
// a step that leaves them different is marked.
//
//   node scripts/list-speed.mjs --profile <step> [--rounds <n>] <app>
//
// Where the time of one step goes in the working tree: the step is run on
// a page that ran every step once, with the profiler of the browser on, and
// the functions are listed by the time spent in each, itself. With
// --against, the published version is listed after it. JSFLAGS adds flags
// for the engine, as `--no-turbo-inlining`, which leaves each function its
// own time.
//
//   node scripts/list-speed.mjs --calls <step> [--against <folder>] <app>
//
// How often one step calls each method of the page that makes, places or
// takes away a node, and how many objects of the engine it leaves: the same
// step, on a page that ran every step once.
//
//   node scripts/list-speed.mjs --trace <step> [--against <folder>] <app>
//
// What the browser itself reports of one step, on a page that ran every step
// once: its trace events by name, with how often each came and how long
// they took together, on the thread of the page and on the others. An event
// inside another is counted in both.
//
//   node scripts/list-speed.mjs --allocs <step> [--against <folder>] <app>
//
// What one step allocates, on a page that ran every step once: the bytes
// by the function that made them, what was collected since included. They
// are sampled, so small makers can be missing.
//
// Nothing is written to disk.

import { execFileSync } from 'node:child_process'
import { chromium } from 'playwright'

const args = process.argv.slice(2)
const option = (name, fallback) => {
  const at = args.indexOf(name)
  return at < 0 ? fallback : args.splice(at, 2)[1]
}
const against = option('--against')
const profiled = option('--profile')
const called = option('--calls')
const traced = option('--trace')
const allocated = option('--allocs')
const rounds = +option('--rounds', 15)
const apps = args.length ? args : ['speed-element-100x100', 'speed-component-100x100', 'speed-element-1x10000']
if (!against && !profiled && !called && !traced && !allocated)
  throw new Error('name the folder of the published version: --against <folder>')

const script = new URL('./bundle-sizes.mjs', import.meta.url).pathname
const root = new URL('..', import.meta.url).pathname
const node = (argv, more, bundle = '1') =>
  execFileSync(process.execPath, argv, {
    encoding: 'utf8',
    maxBuffer: 1 << 28,
    stdio: ['pipe', 'pipe', 'ignore'],
    env: { ...process.env, BUNDLE: bundle },
    ...more,
  })
const bundles = (app) => ({
  published: node(['--input-type=module', '-'], {
    cwd: against,
    input: node(['--import', 'tsx', script, '--standalone', app], { cwd: root }),
  }),
  tree: node(['--import', 'tsx', script, app], { cwd: root }),
})

const median = (values) => {
  const sorted = [...values].sort((a, b) => a - b)
  const mid = sorted.length >> 1
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2
}

const browser = await chromium.launch({
  headless: true,
  executablePath: process.env.CHROME || undefined,
  args: ['--js-flags=--expose-gc' + (process.env.JSFLAGS ? ' ' + process.env.JSFLAGS : '')],
})

const stepsOf = (app) => {
  const rows = +/x(\d+)$/.exec(app)[1]
  return [
    ['create', 'create', rows],
    ['update', 'update'],
    ['swap', 'swap'],
    ['remove', 'remove'],
    ['append', 'append', Math.max(1, Math.round(rows / 10))],
    ['replace', 'create', rows],
    ['clear', 'clear'],
  ]
}

if (profiled) {
  const app = apps[0]
  const steps = stepsOf(app)
  const sources = { tree: node(['--import', 'tsx', script, app], { cwd: root }, 'raw') }
  if (against) {
    sources.published = node(
      ['--input-type=module', '-'],
      { cwd: against, input: node(['--import', 'tsx', script, '--standalone', app], { cwd: root }) },
      'raw',
    )
  }
  // COLD=<pages>: the step is profiled on code that never ran, once on each of that many fresh pages.
  const cold = +(process.env.COLD || 0)
  for (const [which, code] of Object.entries(sources)) {
    // Self time of each function, in microseconds.
    const self = new Map()
    let all = 0
    for (let load = 0; load < (cold || 1); load++) {
      const page = await browser.newPage()
      await page.setContent('<!doctype html><body></body>')
      await page.addScriptTag({ content: code })
      const session = await page.context().newCDPSession(page)
      await session.send('Profiler.enable')
      await session.send('Profiler.setSamplingInterval', { interval: 50 })
      const run = ([, method, arg]) =>
        page.evaluate(
          async ([method, arg]) => {
            window.__store[method](arg)
            for (let hop = 0; hop < 20; hop++) await null
          },
          [method, arg],
        )
      for (let round = 0; round <= (cold ? 0 : rounds); round++) {
        for (const step of steps) {
          // The first round is code that never ran.
          const on = (cold ? round === 0 : round > 0) && step[0] === profiled
          if (on) await session.send('Profiler.start')
          await run(step)
          if (!on) continue
          const { profile } = await session.send('Profiler.stop')
          const at = new Map(profile.nodes.map((entry) => [entry.id, entry]))
          profile.samples.forEach((id, i) => {
            const frame = at.get(id).callFrame
            const name = `${frame.functionName || '(anonymous)'}:${frame.lineNumber + 1}`
            const took = profile.timeDeltas[i]
            self.set(name, (self.get(name) || 0) + took)
            all += took
          })
        }
      }
      await page.close()
    }
    const rounds = cold || +option('--rounds', 15)
    // What the browser does between the calls is no part of the step.
    for (const name of ['(program):0', '(idle):0']) {
      all -= self.get(name) || 0
      self.delete(name)
    }
    console.log(`### ${app}, ${profiled}, ${which}: ${(all / rounds / 1000).toFixed(1)} ms a run, by function`)
    for (const [name, took] of [...self].sort((a, b) => b[1] - a[1]).slice(0, +(process.env.TOP || 45))) {
      console.log(
        '  ' +
          (took / rounds / 1000).toFixed(2).padStart(8) +
          ((100 * took) / all).toFixed(1).padStart(7) +
          '%  ' +
          name,
      )
    }
  }
  await browser.close()
  process.exit(0)
}

if (allocated) {
  const app = apps[0]
  const steps = stepsOf(app)
  const sources = { tree: node(['--import', 'tsx', script, app], { cwd: root }, 'raw') }
  if (against) {
    sources.published = node(
      ['--input-type=module', '-'],
      { cwd: against, input: node(['--import', 'tsx', script, '--standalone', app], { cwd: root }) },
      'raw',
    )
  }
  for (const [which, code] of Object.entries(sources)) {
    const page = await browser.newPage()
    await page.setContent('<!doctype html><body></body>')
    await page.addScriptTag({ content: code })
    const session = await page.context().newCDPSession(page)
    await session.send('HeapProfiler.enable')
    const run = ([, method, arg]) =>
      page.evaluate(
        async ([method, arg]) => {
          window.__store[method](arg)
          for (let hop = 0; hop < 20; hop++) await null
        },
        [method, arg],
      )
    // The bytes each function allocated itself.
    const self = new Map()
    let all = 0
    const add = (entry) => {
      const frame = entry.callFrame
      const name = `${frame.functionName || '(anonymous)'}:${frame.lineNumber + 1}`
      self.set(name, (self.get(name) || 0) + entry.selfSize)
      all += entry.selfSize
      entry.children.forEach(add)
    }
    for (let round = 0; round <= rounds; round++) {
      for (const step of steps) {
        // The first round is code that never ran.
        const on = round > 0 && step[0] === allocated
        if (on)
          await session.send('HeapProfiler.startSampling', {
            samplingInterval: 512,
            includeObjectsCollectedByMajorGC: true,
            includeObjectsCollectedByMinorGC: true,
          })
        await run(step)
        if (on) add((await session.send('HeapProfiler.stopSampling')).profile.head)
      }
    }
    console.log(`### ${app}, ${allocated}, ${which}: ${Math.round(all / rounds / 1024)} kB a run, by function`)
    for (const [name, size] of [...self].sort((a, b) => b[1] - a[1]).slice(0, +(process.env.TOP || 30))) {
      console.log(
        '  ' +
          Math.round(size / rounds / 1024)
            .toString()
            .padStart(8) +
          ' kB' +
          ((100 * size) / all).toFixed(1).padStart(7) +
          '%  ' +
          name,
      )
    }
    await page.close()
  }
  await browser.close()
  process.exit(0)
}

if (traced) {
  const app = apps[0]
  const steps = stepsOf(app)
  const sources = { tree: node(['--import', 'tsx', script, app], { cwd: root }) }
  if (against) sources.published = bundles(app).published
  for (const [which, code] of Object.entries(sources)) {
    const page = await browser.newPage()
    await page.setContent('<!doctype html><body></body>')
    await page.addScriptTag({ content: code })
    const session = await browser.newBrowserCDPSession()
    const events = []
    session.on('Tracing.dataCollected', ({ value }) => events.push(...value))
    for (let round = 0; round < 2; round++) {
      for (const [name, method, arg] of steps) {
        const on = round > 0 && name === traced
        if (on) {
          await session.send('Tracing.start', {
            transferMode: 'ReportEvents',
            traceConfig: {
              includedCategories: [
                'v8',
                'v8.gc',
                'blink_gc',
                'blink.user_timing',
                'devtools.timeline',
                'disabled-by-default-v8.gc',
                'disabled-by-default-devtools.timeline',
              ],
            },
          })
        }
        await page.evaluate(
          async ([method, arg]) => {
            performance.mark('step-start')
            window.__store[method](arg)
            for (let hop = 0; hop < 20; hop++) await null
            performance.mark('step-end')
          },
          [method, arg],
        )
        if (!on) continue
        const done = new Promise((resolve) => session.once('Tracing.tracingComplete', resolve))
        await session.send('Tracing.end')
        await done
      }
    }
    // The thread of the page is the one that ran the step.
    const start = events.find((event) => event.name === 'step-start')
    const end = events.find((event) => event.name === 'step-end')
    const sums = new Map()
    for (const event of events) {
      if (event.ph !== 'X' || !start || !end || event.ts < start.ts || event.ts > end.ts) continue
      const where = event.pid === start.pid && event.tid === start.tid ? 'page  ' : 'other '
      const sum = sums.get(where + event.name) || [0, 0]
      sum[0]++
      sum[1] += event.dur || 0
      sums.set(where + event.name, sum)
    }
    const took = start && end ? (end.ts - start.ts) / 1000 : NaN
    console.log(`### ${app}, ${traced}, ${which}: ${took.toFixed(1)} ms; events by name: count, milliseconds`)
    for (const [name, [count, dur]] of [...sums].sort((a, b) => b[1][1] - a[1][1]).slice(0, +(process.env.TOP || 40))) {
      console.log('  ' + String(count).padStart(7) + (dur / 1000).toFixed(2).padStart(10) + '  ' + name)
    }
    await page.close()
  }
  await browser.close()
  process.exit(0)
}

if (called) {
  const app = apps[0]
  const steps = stepsOf(app)
  const sources = { tree: node(['--import', 'tsx', script, app], { cwd: root }) }
  if (against) sources.published = bundles(app).published
  for (const [which, code] of Object.entries(sources)) {
    const page = await browser.newPage()
    await page.setContent('<!doctype html><body></body>')
    await page.addScriptTag({ content: code })
    await page.evaluate(() => {
      const calls = (window.__calls = {})
      const count = (owner, names) => {
        for (const name of names) {
          const own = owner[name]
          owner[name] = function (...args) {
            calls[name] = (calls[name] || 0) + 1
            return own.apply(this, args)
          }
        }
      }
      count(Node.prototype, ['cloneNode', 'insertBefore', 'appendChild', 'removeChild', 'replaceChild'])
      count(Element.prototype, ['remove', 'append', 'prepend', 'before', 'after', 'replaceWith', 'replaceChildren'])
      count(CharacterData.prototype, ['remove', 'before', 'after', 'replaceWith'])
      count(Document.prototype, ['createElement', 'createTextNode', 'createComment', 'createDocumentFragment'])
      count(Object, ['defineProperty'])
      for (const [owner, name] of [
        [Node.prototype, 'textContent'],
        [CharacterData.prototype, 'data'],
        [Node.prototype, 'nodeValue'],
      ]) {
        const own = Object.getOwnPropertyDescriptor(owner, name)
        Object.defineProperty(owner, name, {
          ...own,
          set(value) {
            calls['set ' + name] = (calls['set ' + name] || 0) + 1
            own.set.call(this, value)
          },
        })
      }
    })
    const session = await page.context().newCDPSession(page)
    await session.send('HeapProfiler.enable')
    const used = async () => {
      await session.send('HeapProfiler.collectGarbage')
      return (await session.send('Runtime.getHeapUsage')).usedSize
    }
    for (let round = 0; round < 2; round++) {
      for (const [name, method, arg] of steps) {
        const on = round > 0 && name === called
        const before = on && (await used())
        if (on) await page.evaluate(() => Object.keys(window.__calls).forEach((key) => delete window.__calls[key]))
        await page.evaluate(
          async ([method, arg]) => {
            window.__store[method](arg)
            for (let hop = 0; hop < 20; hop++) await null
          },
          [method, arg],
        )
        if (!on) continue
        const calls = await page.evaluate(() => window.__calls)
        const kept = (await used()) - before
        console.log(`### ${app}, ${called}, ${which}: ${Math.round(kept / 1024)} kB kept on the heap; calls`)
        for (const key of Object.keys(calls).sort()) console.log('  ' + String(calls[key]).padStart(8) + '  ' + key)
      }
    }
    await page.close()
  }
  await browser.close()
  process.exit(0)
}

for (const app of apps) {
  const steps = stepsOf(app)
  const code = bundles(app)
  // times[which][pass][step] = the script time of each round; layouts likewise
  const times = { published: [[], []], tree: [[], []] }
  const layouts = { published: [[], []], tree: [[], []] }
  const differs = new Set()
  for (let round = 0; round < rounds; round++) {
    const shown = {}
    for (const which of round % 2 ? ['tree', 'published'] : ['published', 'tree']) {
      const page = await browser.newPage()
      await page.setContent('<!doctype html><body></body>')
      await page.addScriptTag({ content: code[which] })
      shown[which] = []
      for (let pass = 0; pass < 2; pass++) {
        for (let i = 0; i < steps.length; i++) {
          const [ms, layout, state] = await page.evaluate(async ([method, arg]) => {
            const store = window.__store
            if (window.gc) window.gc()
            const start = performance.now()
            store[method](arg)
            for (let hop = 0; hop < 20; hop++) await null
            const done = performance.now()
            void document.body.offsetHeight
            const laid = performance.now()
            const text = document.body.textContent
            return [
              done - start,
              laid - done,
              document.querySelectorAll('li').length + ':' + text.length + ':' + text.slice(-40),
            ]
          }, steps[i].slice(1))
          ;(times[which][pass][i] ??= []).push(ms)
          ;(layouts[which][pass][i] ??= []).push(layout)
          shown[which].push(state)
        }
      }
      await page.close()
    }
    // The ids of the rows count up on from one page to the next in neither: the two show the same.
    shown.tree.forEach((state, i) => {
      if (state !== shown.published[i]) differs.add(steps[i % steps.length][0])
    })
  }
  console.log(`### ${app}: median of ${rounds} rounds, script time in milliseconds`)
  for (const [pass, title] of [
    [0, 'code that never ran'],
    [1, 'code that ran once'],
  ]) {
    console.log(`  ${title}`)
    console.log('    step       published      tree     ratio    layout: published, tree')
    let log = 0
    steps.forEach(([label], i) => {
      const was = median(times.published[pass][i])
      const now = median(times.tree[pass][i])
      log += Math.log(now / was)
      console.log(
        '    ' +
          label.padEnd(10) +
          was.toFixed(2).padStart(10) +
          now.toFixed(2).padStart(10) +
          (now / was).toFixed(3).padStart(10) +
          median(layouts.published[pass][i]).toFixed(1).padStart(12) +
          median(layouts.tree[pass][i]).toFixed(1).padStart(10) +
          (differs.has(label) ? '   the two pages differ' : ''),
      )
    })
    console.log(
      '    ' +
        'geometric mean'.padEnd(30) +
        Math.exp(log / steps.length)
          .toFixed(3)
          .padStart(10),
    )
  }
}

await browser.close()
