import assert from 'node:assert/strict'
import { installDom, flushMicrotasks } from '../../../../tests/helpers/jsdom-setup'
import { buildEvalPrelude, loadRuntimeModules, mergeEvalBindings, transformGeaSourceToEvalBody } from './compile'
import { CompiledStore } from '../../../gea/src/runtime/compiled-store'
import { CompiledLeanStore } from '../../../gea/src/runtime/compiled-lean-store'
import { GEA_PROXY_RAW } from '../../../gea/src/runtime/symbols'

// A compiled application mounted on one of the three stores an application
// can end up with. After a change the mounted page is compared with a page
// rendered for the first time from a copy of the same state: whatever the
// update did, a first render of that state is what the page must show.

export const KINDS = ['Store', 'CompiledStore', 'CompiledLeanStore'] as const
export type Kind = (typeof KINDS)[number]
export type State = Record<string, any>
/** Adds getters and methods to the store class of the kind under test. */
export type Members = (Base: any) => any

export interface AppSource {
  /** Module code before the App class, e.g. a child component. */
  pre?: string
  /** What the App class has besides template(): a field, a hook. */
  own?: string
  /** Statements at the top of template(). */
  locals?: string
  jsx: string
}

export interface StoreSource {
  state: () => State
  members?: Members
}

export interface LivePage {
  root: Element
  /** The mounted application, for what it keeps on itself: a `ref`. */
  view: any
  /** The stores by the name the template uses for them. */
  stores: Record<string, any>
  flush(): Promise<void>
  /** The page as text: markup without what differs between two renders, then the state of form controls. */
  shape(): string
  /** Fails unless the page equals a first render of a copy of the state. */
  sameAsFresh(label: string): Promise<void>
  close(): void
}

function createStore(kind: Kind, Store: any, source: StoreSource, state: State): any {
  const members = source.members ?? ((Base: any) => class extends Base {})
  if (kind === 'Store') return new (members(Store))(state)
  const store = new (members(kind === 'CompiledStore' ? CompiledStore : CompiledLeanStore))()
  return Object.assign(store, state)
}

/**
 * A copy of what the stores hold. An object held in two places is one object
 * in the copy too. Where the state holds what a store handed out, as after
 * `store.row = { ...store.row }`, the copy has the object behind it.
 */
function copyStates(stores: Record<string, any>): Record<string, State> {
  const copies = new Map<object, object>()
  const copy = (given: any): any => {
    const value = given?.[GEA_PROXY_RAW] ?? given
    if (!value || typeof value !== 'object') return value
    const known = copies.get(value)
    if (known) return known
    const made = (out: object) => (copies.set(value, out), out)
    if (Array.isArray(value)) {
      const out = made([]) as any[]
      for (const entry of value) out.push(copy(entry))
      return out
    }
    if (value instanceof Set) {
      const out = made(new Set()) as Set<any>
      for (const entry of value) out.add(copy(entry))
      return out
    }
    if (value instanceof Map) {
      const out = made(new Map()) as Map<any, any>
      for (const [key, entry] of value) out.set(copy(key), copy(entry))
      return out
    }
    const type = Object.getPrototypeOf(value)
    if (type !== Object.prototype && type !== null) return made(structuredClone(value))
    const out = made({}) as Record<string, any>
    for (const key of Object.keys(value)) out[key] = copy(value[key])
    return out
  }
  const all: Record<string, State> = {}
  for (const name of Object.keys(stores)) {
    const fields = stores[name][GEA_PROXY_RAW]
    all[name] = {}
    for (const key of Object.keys(fields)) all[name][key] = copy(fields[key])
  }
  return all
}

function controls(root: Element): string {
  const out: string[] = []
  for (const el of root.querySelectorAll('input, select, textarea, option')) {
    const control = el as HTMLInputElement & HTMLOptionElement
    const tag = el.tagName.toLowerCase()
    if (tag === 'option') out.push(`option ${control.selected}`)
    else if (control.type === 'checkbox' || control.type === 'radio') out.push(`${tag} checked=${control.checked}`)
    else out.push(`${tag} value=${JSON.stringify(control.value)}`)
  }
  return out.join(', ')
}

export function shapeOf(root: Element): string {
  const markup = root.innerHTML
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/\s(?:id|key|data-gea[\w-]*)="[^"]*"/g, '')
    .replace(/\sstyle="display:\s*contents;?"/g, '')
    .replace(/<span><\/span>/g, '')
    // A class added later comes last: the order of the names shows nowhere.
    .replace(
      /\sclass="([^"]*)"/g,
      (_all, names: string) => ` class="${names.split(/\s+/).filter(Boolean).sort().join(' ')}"`,
    )
  const state = controls(root)
  return state ? `${markup} || ${state}` : markup
}

/**
 * A shape with the attributes of every element in the order of their names.
 * An attribute that was taken away and written again comes last in the page,
 * and where it stands shows nowhere.
 */
export function sortedAttributes(shape: string): string {
  return shape.replace(
    /<([a-zA-Z][\w:-]*)((?:\s+[^\s"=<>/]+(?:="[^"]*")?)+)\s*>/g,
    (_all, tag: string, attributes: string) =>
      `<${tag} ${(attributes.match(/[^\s"=<>/]+(?:="[^"]*")?/g) ?? []).sort().join(' ')}>`,
  )
}

const compiled = new Map<string, Promise<string>>()

function compile(source: AppSource): Promise<string> {
  const text = `
    import { Component } from '@geajs/core'
    ${source.pre ?? ''}
    export default class App extends Component {
      ${source.own ?? ''}
      template() {
        ${source.locals ?? ''}
        return ${source.jsx}
      }
    }
  `
  let body = compiled.get(text)
  if (!body) {
    body = transformGeaSourceToEvalBody(text, `/virtual/LivePage${compiled.size}.tsx`)
    compiled.set(text, body)
  }
  return body
}

let pages = 0

export async function openPage(kind: Kind, source: AppSource, sources: Record<string, StoreSource>): Promise<LivePage> {
  const restore = installDom()
  const views: any[] = []
  const close = () => {
    for (const view of views) {
      try {
        view.dispose()
      } catch {
        /* already disposed */
      }
    }
    restore()
  }
  try {
    const [{ default: Component }, { Store }] = await loadRuntimeModules(`live-page-${kind}-${pages++}`)
    const body = buildEvalPrelude() + (await compile(source))
    const mount = (stores: Record<string, any>) => {
      const all = mergeEvalBindings({ Component, ...stores })
      const App = new Function(...Object.keys(all), `${body}\nreturn App;`)(...Object.values(all))
      const root = document.createElement('div')
      document.body.appendChild(root)
      const view = new App()
      views.push(view)
      view.render(root)
      return { root, view }
    }
    const make = (states: Record<string, State>) => {
      const stores: Record<string, any> = {}
      for (const name of Object.keys(sources)) stores[name] = createStore(kind, Store, sources[name], states[name])
      return stores
    }
    const first: Record<string, State> = {}
    for (const name of Object.keys(sources)) first[name] = sources[name].state()
    const stores = make(first)
    const live = mount(stores)
    await flushMicrotasks()
    return {
      root: live.root,
      view: live.view,
      stores,
      flush: flushMicrotasks,
      shape: () => shapeOf(live.root),
      async sameAsFresh(label) {
        const fresh = mount(make(copyStates(stores)))
        await flushMicrotasks()
        try {
          assert.equal(
            sortedAttributes(shapeOf(live.root)),
            sortedAttributes(shapeOf(fresh.root)),
            `${label} (same as a first render)`,
          )
        } finally {
          views.splice(views.indexOf(fresh.view), 1)
          fresh.view.dispose()
          fresh.root.remove()
        }
      },
      close,
    }
  } catch (error) {
    close()
    throw error
  }
}

export interface Scenario extends AppSource {
  name: string
  /** The stores by the name the template uses for them. One named `store` when only `state` is given. */
  stores?: Record<string, StoreSource>
  state?: () => State
  members?: Members
  /** The page after the first render, as `shapeOf` gives it. */
  first: string
  /** Each step changes something and names the page that must follow. */
  steps: [change: (stores: Record<string, any>, root: Element) => void, expected: string][]
}

export async function runScenario(scenario: Scenario, kind: Kind): Promise<void> {
  const sources = scenario.stores ?? { store: { state: scenario.state!, members: scenario.members } }
  const page = await openPage(kind, scenario, sources)
  try {
    assert.equal(page.shape(), scenario.first, 'first render')
    for (const [index, [change, expected]] of scenario.steps.entries()) {
      change(page.stores, page.root)
      await page.flush()
      const label = `step ${index + 1}: ${change.toString().replace(/\s+/g, ' ')}`
      assert.equal(page.shape(), expected, label)
      await page.sameAsFresh(label)
    }
  } finally {
    page.close()
  }
}
