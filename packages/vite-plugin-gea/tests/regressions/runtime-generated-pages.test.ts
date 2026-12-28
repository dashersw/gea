import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { GEA_PROXY_RAW } from '../../../gea/src/runtime/symbols'
import {
  childrenOf,
  firstState,
  keysAreUnique,
  members,
  pageOf,
  random,
  writeOf,
  type Write,
} from '../helpers/generated-page'
import { KINDS, openPage, type Kind } from '../helpers/live-page'

// Pages made from a seed, changed by writes made from the same seed. After
// every change the page must equal a first render of the state it shows. No
// scenario here names what a page looks like, so a shape of template or a
// kind of write that nobody thought to write a scenario for is covered too.
//
// A failure is reduced before it is reported: to the children of the root
// element and the writes without which the page still comes out different.
//
// GEA_PAGE_SEEDS=from-to runs other seeds, or a list such as 7,40-60, and
// GEA_PAGE_STEPS=n more changes. GEA_PAGE_KINDS=Store runs one kind of store.

const SEEDS = (process.env.GEA_PAGE_SEEDS ?? '1-120').split(',').flatMap((part) => {
  const [from, to = from] = part.split('-').map(Number)
  return Array.from({ length: to - from + 1 }, (_, i) => from + i)
})
const ONLY = process.env.GEA_PAGE_KINDS?.split(',')
const STEPS = Number(process.env.GEA_PAGE_STEPS ?? 14)

/** A write, and whether the page is brought up to date and compared after it. */
interface Step extends Write {
  compare: boolean
}

/** What went wrong with a page, or nothing. */
type Failure = { error: unknown; at: number } | undefined

/** Runs `steps` on a page with `children`. With no steps given, makes them from the seed as it goes. */
async function play(seed: number, kind: Kind, children: string[], steps?: Step[]): Promise<[Failure, Step[]]> {
  const done: Step[] = []
  let page
  try {
    page = await openPage(kind, pageOf(children), { store: { state: () => firstState(seed), members } })
  } catch (error) {
    return [{ error, at: 0 }, done]
  }
  try {
    const store = page.stores.store
    const r = random(seed * 7919 + 13)
    const ids = { next: 100 }
    // Sometimes several writes before the page is brought up to date.
    let burst = 0
    const next = (): Step | undefined => {
      if (steps) return steps[done.length]
      if (!burst) burst = r.chance(0.3) ? 2 + r.int(3) : 1
      return { ...writeOf(r, store[GEA_PROXY_RAW], ids), compare: --burst === 0 }
    }
    for (let compared = 0, step = next(); step && compared < STEPS; step = next()) {
      done.push(step)
      try {
        step.run(store)
      } catch (error) {
        // A write of the full run that no longer fits the state: not what is looked for.
        if (steps) return [undefined, done]
        throw error
      }
      if (!keysAreUnique(store[GEA_PROXY_RAW])) {
        if (steps) return [undefined, done]
        throw new Error(`write ${done.length} (${step.label}) gave two rows one key: a mistake of the generator`)
      }
      if (!step.compare) continue
      compared++
      await page.flush()
      await page.sameAsFresh(`after write ${done.length}`)
    }
    return [undefined, done]
  } catch (error) {
    return [{ error, at: done.length }, done]
  } finally {
    page.close()
  }
}

/** The smallest page and run of writes found that still fail. */
async function reduce(seed: number, kind: Kind, children: string[], steps: Step[]) {
  const fails = async (c: string[], s: Step[]) => (await play(seed, kind, c, s))[0]
  let failure = await fails(children, steps)
  // Played again, the same writes gave a page equal to a first render.
  if (!failure) return undefined
  // The comparison belongs to the page, not to a write: keep it when a write goes.
  const without = (list: Step[], at: number) => {
    const rest = list.filter((_, i) => i !== at)
    if (list[at].compare && at > 0 && rest[at - 1]) rest[at - 1] = { ...rest[at - 1], compare: true }
    return rest
  }
  for (let again = true; again; ) {
    again = false
    for (let i = children.length - 1; i >= 0 && children.length > 1; i--) {
      const fewer = children.filter((_, at) => at !== i)
      const found = await fails(fewer, steps)
      if (found) [children, failure, again] = [fewer, found, true]
    }
    for (let i = steps.length - 1; i >= 0; i--) {
      const fewer = without(steps, i)
      const found = await fails(children, fewer)
      if (found) [steps, failure, again] = [fewer.slice(0, found.at), found, true]
    }
  }
  return { children, steps, failure }
}

function difference(error: unknown): string {
  if (!(error instanceof assert.AssertionError) || typeof error.actual !== 'string') {
    return error instanceof Error ? (error.stack ?? error.message) : String(error)
  }
  const actual = error.actual as string
  const expected = error.expected as string
  let at = 0
  while (at < actual.length && actual[at] === expected[at]) at++
  const from = Math.max(0, actual.lastIndexOf('<', Math.max(0, at - 60)))
  const part = (text: string) => `${from ? '…' : ''}${text.slice(from, at + 220)}${text.length > at + 220 ? '…' : ''}`
  return `the page:        ${part(actual)}\na first render:  ${part(expected)}`
}

async function run(seed: number, kind: Kind): Promise<void> {
  const children = childrenOf(seed)
  const [failure, steps] = await play(seed, kind, children)
  if (!failure) return
  const least = await reduce(seed, kind, children, steps)
  if (!least) {
    const all = steps.map((step) => `${step.label}${step.compare ? ' ⏎' : ''}`).join('  ')
    throw new Error(
      `seed ${seed} on ${kind}, which did not fail when its writes were played again:\n` +
        `${pageOf(children).jsx}\nwrites (⏎: page compared): ${all}\n${difference(failure.error)}`,
      { cause: failure.error },
    )
  }
  const writes = least.steps.map((step) => `${step.label}${step.compare ? ' ⏎' : ''}`).join('  ')
  throw new Error(
    `seed ${seed} on ${kind}, reduced from ${children.length} children and ${steps.length} writes:\n` +
      `${pageOf(least.children).jsx}\nwrites (⏎: page compared): ${writes || '(none: first render)'}\n` +
      difference(least.failure.error),
    { cause: failure.error },
  )
}

for (const kind of KINDS) {
  if (ONLY && !ONLY.includes(kind)) continue
  describe(`generated pages stay equal to a first render, with ${kind}`, () => {
    for (const seed of SEEDS) it(`seed ${seed}`, () => run(seed, kind))
  })
}
