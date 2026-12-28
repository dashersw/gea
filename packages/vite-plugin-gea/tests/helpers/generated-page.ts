import type { AppSource, Members, State } from './live-page'

// Templates and writes made from a seed. A template is put together from the
// shapes an application writes: text, conditions, lists with every kind of
// callback, attributes, form controls, child components, tables, fragments.
// The writes are the ones an application makes to its store: fields, rows,
// nested objects, arrays replaced or changed in place, an object put into a
// second field. Nothing here knows what the page should look like: the test
// compares the page with a first render of the same state.

export interface Random {
  (): number
  int(below: number): number
  pick<T>(list: readonly T[]): T
  chance(p: number): boolean
}

export function random(seed: number): Random {
  let a = seed >>> 0
  const next = (() => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }) as Random
  next.int = (below) => Math.floor(next() * below)
  next.pick = (list) => list[next.int(list.length)]
  next.chance = (p) => next() < p
  return next
}

const row = (id: number, name: string) => ({
  id,
  name,
  done: id % 2 === 0,
  tags: [`t${id}`],
  more: { city: `c${id}` },
})

/** The state every generated page starts from. Some start with an object held twice. */
export function firstState(seed: number): State {
  const r = random(seed ^ 0x9e3779b9)
  const items = [row(1, 'a'), row(2, 'b'), row(3, 'c')]
  const m2 = { id: 12, name: 'm2' }
  return {
    on: r.chance(0.5),
    n: r.int(4),
    msg: 'hello',
    kind: r.pick(['a', 'b', 'c']),
    items,
    // Rows that are arrays, each a key and a number.
    pairs: [
      ['x', 1],
      ['y', 2],
      ['z', 3],
    ],
    fav: r.chance(0.4) ? [items[r.int(3)]] : [],
    picked: r.chance(0.4) ? items[r.int(3)] : null,
    groups: [
      { id: 'g1', title: 'one', members: [{ id: 11, name: 'm1' }, m2] },
      { id: 'g2', title: 'two', members: r.chance(0.4) ? [{ id: 13, name: 'm3' }, m2] : [{ id: 13, name: 'm3' }] },
    ],
  }
}

/** Getters and methods of the store class. */
export const members: Members = (Base) =>
  class extends Base {
    get open() {
      return this.items.filter((i: any) => !i.done)
    }
    get all() {
      return this.items
    }
    get title() {
      return this.on ? this.msg : this.kind
    }
    clearDone() {
      this.items.forEach((i: any) => {
        i.done = false
      })
    }
    rename(suffix: string) {
      for (const i of this.items) i.name += suffix
    }
  }

const PRE = `
const label = (n: number) => (n > 2 ? 'many' : 'few')
const describe = (s: any) => (s.on ? s.msg : s.kind)
const nameOf = (i: any) => i.name
function Badge({ text, on }: any) { return <span class={{ on }}>{text}</span> }
class Card extends Component { template() { return <section><h3>{this.props.title}</h3><div>{this.props.body}</div></section> } }
class Box extends Component { template() { return <aside>{this.props.children}</aside> } }
class Rows extends Component { template() { return <ol>{this.props.rows.map((r: any) => <li key={r.id} class={{ done: r.done }}>{r.name}{r.more?.city}</li>)}</ol> } }
class Names extends Component { template() { return <p>{this.props.rows.map((r: any) => r.name).join(this.props.by)}</p> } }
`

class Gen {
  constructor(readonly r: Random) {}

  /** What a row shows of its item `v`. `n` names the index parameter when the callback has one. */
  rowPart(v: string, n?: string): string {
    const parts = [
      `{${v}.name}`,
      `{${v}.name.toUpperCase()}`,
      `<b>{${v}.name}</b>`,
      `{${v}.done ? <b>{${v}.name}</b> : <i>{${v}.name}</i>}`,
      `{${v}.done && <u>done</u>}`,
      `{${v}.done}`,
      `{${v}.done && ${v}.name}`,
      `{${v}.done || ${v}.more.city}`,
      `{${v}.more.city}`,
      `<span class={{ done: ${v}.done }}>{${v}.name}</span>`,
      `{${v}.tags.map((t) => <em key={t}>{t}</em>)}`,
      `{${v}.tags.join('+')}`,
      `{store.msg}`,
      `{store.picked?.id === ${v}.id ? '*' : ''}`,
      `<s class={{ picked: store.picked?.id === ${v}.id, on: store.on }}>{${v}.id}</s>`,
      `<Badge text={${v}.name} on={${v}.done} />`,
      `<input type="checkbox" checked={${v}.done} />`,
      `<input value={${v}.name} />`,
      `{${v}.done ? ${v}.more.city : store.msg}`,
    ]
    if (n) parts.push(`{${n}}`, `{${n} + 1}:{${v}.name}`)
    return this.r.pick(parts)
  }

  rowBody(v: string, n?: string): string {
    let out = this.rowPart(v, n)
    while (this.r.chance(0.35)) out += this.rowPart(v, n)
    return out
  }

  /** An expression for an array of item rows. */
  source(): string {
    return this.r.pick([
      'store.items',
      'store.items',
      'store.items',
      'store.fav',
      'store.fav',
      'store.open',
      'store.all',
      'store.items.filter((i) => !i.done)',
      'store.items.filter((i) => i.done)',
      'store.items.slice(0, 2)',
      '[...store.items].reverse()',
      'store.items.slice().sort((a, b) => a.name.localeCompare(b.name))',
    ])
  }

  /** A list of item rows, as an element. */
  list(): string {
    const r = this.r
    const src = this.source()
    const under = (rows: string) =>
      r.pick([rows, rows, rows, `store.on && ${rows}`, `store.on ? ${rows} : <i>none</i>`, `store.n > 1 && ${rows}`])
    switch (r.int(13)) {
      case 0:
        return `<ul>{${under(`${src}.map((i) => <li key={i.id}>${this.rowBody('i')}</li>)`)}}</ul>`
      case 1:
        return `<ul>{${under(`${src}.map((i, n) => <li key={i.id}>${this.rowBody('i', 'n')}</li>)`)}}</ul>`
      case 2:
        return `<ul>{${src}.map((i) => i.done ? <li key={i.id}>${this.rowBody('i')}</li> : <li key={i.id} class="open">${this.rowBody('i')}</li>)}</ul>`
      case 3:
        return `<ul>{${src}.map((i) => i.done ? null : <li key={i.id}>${this.rowBody('i')}</li>)}</ul>`
      case 4:
        return `<ul>{${under(`${src}.map((i) => { const text = i.name + '!'; return <li key={i.id}>{text}${this.rowBody('i')}</li> })`)}}</ul>`
      case 5:
        return `<p>{${under(`${src}.map((i) => i.name)`)}}</p>`
      case 6:
        return `<p>{${src}.map(nameOf)}</p>`
      case 7:
        return `<table>${r.chance(0.5) ? '' : '<tbody>'}{${src}.map((i) => <tr key={i.id}><td>${this.rowBody('i')}</td><td>{i.more.city}</td></tr>)}${r.chance(0.5) ? '' : ''}</table>`.replace(
          /<tbody>(.*)<\/table>$/,
          '<tbody>$1</tbody></table>',
        )
      case 8:
        return `<select value={String(store.n)}>{${src}.map((i) => <option key={i.id} value={String(i.id)}>{i.name}</option>)}</select>`
      case 9:
        return `<div>{${under(`${src}.map((i) => <Card key={i.id} title={i.name} body={${r.pick(['i.more.city', 'i.done && <b>{i.name}</b>', 'store.msg'])}} />)`)}}</div>`
      case 10:
        return `<ol>{${src}.map((i) => <li key={i.id}>${this.rowBody('i')}{i.done ? <b>{i.tags.length}</b> : null}</li>)}</ol>`
      case 11:
        return `<ul><li>first</li>{${src}.map((i) => <li key={i.id}>${this.rowBody('i')}</li>)}<li>{store.msg}</li></ul>`
      default:
        return `<div><>{${src}.map((i) => <b key={i.id}>${this.rowBody('i')}</b>)}<i>{store.n}</i></></div>`
    }
  }

  /** A list whose rows are arrays. A write into such a row names no row. */
  pairs(): string {
    return this.r.pick([
      `<ol>{store.pairs.map(([k, v]) => <li key={k}>{k}={v}</li>)}</ol>`,
      `<ol>{store.pairs.map(([k, v], n) => <li key={k} class={{ big: v > 2 }}>{n}:{v > 2 ? <b>{k}</b> : <i>{k}={v}</i>}</li>)}</ol>`,
      `<ol>{store.pairs.map((p) => <li key={p[0]}>{p[1] > 2 ? <b>{p[0]}</b> : p[1]}</li>)}</ol>`,
      `<ol>{store.pairs.filter((p) => p[1] > 1).map(([k, v]) => <li key={k}><Badge text={k} on={v > 2} /></li>)}</ol>`,
      `<p>{store.pairs.map(([k, v]) => k + v).join(' ')}</p>`,
    ])
  }

  groups(): string {
    const r = this.r
    const member = r.pick([
      `<b key={m.id}>{m.name}</b>`,
      `<b key={m.id} class={{ picked: store.picked?.id === m.id }}>{m.name}</b>`,
      `<Badge key={m.id} text={m.name} on={store.on} />`,
      // One binding that reads the row above, its own row and a list beside both.
      `<b key={m.id} class={{ many: g.members.length > 2, long: m.name.length > 3 }}>{g.title + ':' + m.name + store.items.length}</b>`,
    ])
    const extra = r.pick([
      '',
      `<i>{g.members.map((m) => m.name).join('+')}</i>`,
      `<i>{g.members.length}</i>`,
      `<h4>{g.title}</h4>`,
    ])
    const src = r.pick(['store.groups', 'store.groups', 'store.groups.filter((g) => g.members.length > 0)'])
    return `<div>{${src}.map((g) => <section key={g.id}>${extra}{g.members.map((m) => ${member})}</section>)}</div>`
  }

  text(): string {
    return this.r.pick([
      `<p>{store.msg}</p>`,
      `<p>{store.msg} and {store.n}</p>`,
      `<p>{store.on}{store.on && store.msg}</p>`,
      `<p>{store.picked !== null}{store.n > 2 || store.kind}</p>`,
      `<p>{store.msg.toUpperCase()}</p>`,
      `<p>{label(store.n)}</p>`,
      `<p>{describe(store)}</p>`,
      `<p>{store.title}</p>`,
      `<p>{store.picked?.name ?? 'none'}</p>`,
      `<p>{store.picked?.more.city}</p>`,
      `<p>{store.picked ? store.picked.tags.join(',') : '-'}</p>`,
      `<p>{store.items.length}/{store.items.filter((i) => i.done).length}</p>`,
      `<p>{store.items.map((i) => i.name).join(',')}</p>`,
      `<p>{store.fav.length ? store.fav[0].name : 'empty'}</p>`,
      `<p>{store.items[0]?.name}</p>`,
      `<p>{store.items[store.n]?.name ?? 'out'}</p>`,
      `<p>{store.groups[0].members.map((m) => m.name).join('+')}</p>`,
      `<p>{store.open.length} open</p>`,
      `<p>{store.items.some((i) => i.done) ? 'some' : 'none'} done</p>`,
    ])
  }

  attrs(depth: number): string {
    const inner = this.child(depth + 1)
    return this.r.pick([
      `<div class={{ on: store.on, big: store.n > 2 }}>${inner}</div>`,
      `<div class={store.kind}>${inner}</div>`,
      `<div class={\`k-\${store.kind}\`} title={store.msg}>${inner}</div>`,
      `<div data-n={store.n} hidden={store.on}>${inner}</div>`,
      `<p style={{ opacity: store.on ? 1 : 0.5 }}>{store.msg}</p>`,
      `<a href={\`#\${store.kind}\`} class={{ active: store.picked !== null }}>${inner}</a>`,
    ])
  }

  form(): string {
    return this.r.pick([
      `<input value={store.msg} />`,
      `<input type="checkbox" checked={store.on} />`,
      `<textarea value={store.msg}></textarea>`,
      `<div><input type="radio" name="k" value="a" checked={store.kind === 'a'} /><input type="radio" name="k" value="b" checked={store.kind === 'b'} /><input type="radio" name="k" value="c" checked={store.kind === 'c'} /></div>`,
      `<select value={store.kind}><option value="a">A</option><option value="b">B</option><option value="c">C</option></select>`,
      `<input type="checkbox" checked={store.picked?.done ?? false} />`,
    ])
  }

  component(depth: number): string {
    const r = this.r
    return r.pick([
      `<Badge text={store.msg} on={store.on} />`,
      `<Badge text={store.picked?.name ?? '-'} on={store.picked?.done} />`,
      `<Card title={store.msg} body={store.on && <b>{store.msg}</b>} />`,
      `<Card title={store.title} body={store.on ? <i>on</i> : <u>{store.kind}</u>} />`,
      `<Card title={label(store.n)} body={store.items.map((i) => <b key={i.id}>{i.name}</b>)} />`,
      `<Box>${this.child(depth + 1)}</Box>`,
      `<Rows rows={store.items} />`,
      `<Rows rows={store.${r.pick(['fav', 'open', 'all'])}} />`,
      `<Rows rows={store.items.filter((i) => ${r.pick(['i.done', '!i.done', 'i.id !== store.picked?.id'])})} />`,
      `<Rows rows={store.groups[${r.int(2)}]?.members ?? []} />`,
      `<Names rows={store.${r.pick(['items', 'fav', 'open'])}} by={store.on ? '+' : ','} />`,
    ])
  }

  /** An expression that can stand as a branch of a condition. */
  branch(depth: number): string {
    const r = this.r
    if (depth >= 3) return r.pick([`<b>yes</b>`, `store.msg`, `'text'`, `null`])
    return r.pick([
      () => this.element(depth + 1),
      () => this.element(depth + 1),
      () => `<b>{store.msg}</b>`,
      () => `store.msg`,
      () => `'text'`,
      () => `<>${this.child(depth + 1)}${this.child(depth + 1)}</>`,
      () => `store.items.map((i) => <b key={i.id}>{i.name}</b>)`,
    ])()
  }

  condition(depth: number): string {
    const r = this.r
    const test = r.pick([
      'store.on',
      '!store.on',
      'store.n > 2',
      'store.picked',
      'store.items.length > 2',
      `store.kind === 'a'`,
    ])
    switch (r.int(4)) {
      case 0:
        return `{${test} && ${this.branch(depth)}}`
      case 1:
        return `{${test} ? ${this.branch(depth)} : ${this.branch(depth)}}`
      case 2:
        return `{${test} ? ${this.branch(depth)} : null}`
      default:
        return `{store.kind === 'a' ? ${this.branch(depth)} : store.kind === 'b' ? ${this.branch(depth)} : ${this.branch(depth)}}`
    }
  }

  /** One element. */
  element(depth: number): string {
    const r = this.r
    const kinds: (() => string)[] = [
      () => this.text(),
      () => this.text(),
      () => this.list(),
      () => this.list(),
      () => this.list(),
      () => this.groups(),
      () => this.pairs(),
      () => this.form(),
      () => this.component(depth),
    ]
    if (depth < 3) {
      kinds.push(
        () => this.attrs(depth),
        () => `<div>${this.child(depth + 1)}${this.child(depth + 1)}</div>`,
        () => `<div><>${this.child(depth + 1)}<>${this.child(depth + 1)}</></></div>`,
      )
    }
    return r.pick(kinds)()
  }

  /** One child of an element: an element or a `{...}` part. */
  child(depth: number): string {
    return depth < 3 && this.r.chance(0.3) ? this.condition(depth) : this.element(depth)
  }
}

/** The children of the root element of the application of a seed. */
export function childrenOf(seed: number): string[] {
  const g = new Gen(random(seed))
  const children: string[] = []
  const count = 2 + g.r.int(4)
  for (let i = 0; i < count; i++) children.push(g.child(0))
  return children
}

/** An application with these children in its root element. */
export function pageOf(children: string[]): AppSource {
  return { pre: PRE, jsx: `<div>${children.join('')}</div>` }
}

export interface Write {
  label: string
  run(store: any): void
}

const WORDS = ['red', 'blue', 'green', 'x', 'long word', '', 'Zed', 'amber']

/**
 * True while every array of `raw` that a list shows has each key once. A
 * run of writes with some left out can break that: two rows with one key are
 * a mistake of the application, not what is looked for.
 */
export function keysAreUnique(raw: State): boolean {
  const once = (rows: any[]) => new Set(rows.map((row) => row?.id)).size === rows.length
  const pairs: any[] = raw.pairs
  return (
    once(raw.items) &&
    once(raw.fav) &&
    once(raw.groups) &&
    raw.groups.every((g: any) => once(g.members)) &&
    new Set(pairs.map((pair) => pair[0])).size === pairs.length
  )
}

/**
 * A write that is valid for the state `raw` as it is now. Keys stay unique
 * in every array: a row is in `fav` once, a member in a group once.
 */
export function writeOf(r: Random, raw: State, ids: { next: number }): Write {
  const word = () => r.pick(WORDS)
  // What a write puts into the store is made when the write runs: a run
  // that is played again must not get the objects of the run before.
  const fresh = () => {
    const id = ids.next++
    const done = r.chance(0.5)
    return { id, make: () => ({ id, name: `n${id}`, done, tags: [`t${id}`], more: { city: `c${id}` } }) }
  }
  const write = (label: string, run: (s: any) => void): Write => ({ label, run })
  const items: any[] = raw.items
  const fav: any[] = raw.fav
  const groups: any[] = raw.groups
  const pairs: any[] = raw.pairs
  const at = (list: any[]) => r.int(list.length)
  // By key: a row can have been replaced by a copy of itself.
  const has = (list: any[], row: any) => list.some((other) => other.id === row.id)
  const makers: (() => Write | undefined)[] = [
    () => write(`on = ${!raw.on}`, (s) => (s.on = !s.on)),
    () => {
      const n = r.int(6)
      return write(`n = ${n}`, (s) => (s.n = n))
    },
    () => {
      const w = word()
      return write(`msg = '${w}'`, (s) => (s.msg = w))
    },
    () => {
      const k = r.pick(['a', 'b', 'c'])
      return write(`kind = '${k}'`, (s) => (s.kind = k))
    },
    // Rows of the list.
    () => {
      if (!items.length) return
      const k = at(items)
      const w = word()
      return write(`items[${k}].name = '${w}'`, (s) => (s.items[k].name = w))
    },
    () => {
      if (!items.length) return
      const k = at(items)
      return write(`items[${k}].done toggled`, (s) => (s.items[k].done = !s.items[k].done))
    },
    () => {
      if (!items.length) return
      const k = at(items)
      const w = word()
      return write(`items[${k}].more.city = '${w}'`, (s) => (s.items[k].more.city = w))
    },
    () => {
      if (!items.length) return
      const k = at(items)
      const w = word()
      return write(`items[${k}].more = { city: '${w}' }`, (s) => (s.items[k].more = { city: w }))
    },
    () => {
      if (!items.length) return
      const k = at(items)
      const tag = `t${ids.next++}`
      return write(`items[${k}].tags.push('${tag}')`, (s) => s.items[k].tags.push(tag))
    },
    () => {
      if (!items.length) return
      const k = at(items)
      return write(`items[${k}].tags.pop()`, (s) => s.items[k].tags.pop())
    },
    () => {
      if (!items.length) return
      const k = at(items)
      const tags = [`t${ids.next++}`, `t${ids.next++}`]
      return write(`items[${k}].tags = [${tags}]`, (s) => (s.items[k].tags = [...tags]))
    },
    () => {
      if (!items.length) return
      const k = at(items)
      return write(`items[${k}].tags.reverse()`, (s) => s.items[k].tags.reverse())
    },
    // The list itself.
    () => {
      if (items.length >= 6) return
      const item = fresh()
      return write(`items.push(#${item.id})`, (s) => s.items.push(item.make()))
    },
    () => {
      if (items.length >= 6) return
      const item = fresh()
      return write(`items.unshift(#${item.id})`, (s) => s.items.unshift(item.make()))
    },
    () => {
      if (!items.length) return
      const k = at(items)
      return write(`items.splice(${k}, 1)`, (s) => s.items.splice(k, 1))
    },
    () => {
      if (items.length >= 6) return
      const k = r.int(items.length + 1)
      const item = fresh()
      return write(`items.splice(${k}, 0, #${item.id})`, (s) => s.items.splice(k, 0, item.make()))
    },
    () => write(`items.reverse()`, (s) => s.items.reverse()),
    () => write(`items.sort(by name)`, (s) => s.items.sort((a: any, b: any) => a.name.localeCompare(b.name))),
    () => {
      if (items.length < 2) return
      const a = at(items)
      const b = (a + 1 + r.int(items.length - 1)) % items.length
      return write(`items[${a}] and items[${b}] exchanged`, (s) => {
        const held = s.items[a]
        s.items[a] = s.items[b]
        s.items[b] = held
      })
    },
    () => write(`items = items.filter(not done)`, (s) => (s.items = s.items.filter((i: any) => !i.done))),
    () => write(`items = [...items].reverse()`, (s) => (s.items = [...s.items].reverse())),
    () => {
      if (!items.length) return
      const k = at(items)
      const item = fresh()
      return write(`items[${k}] = #${item.id}`, (s) => (s.items[k] = item.make()))
    },
    // A row replaced by a copy of itself, as an update that changes no object does it.
    () => {
      if (!items.length) return
      const k = at(items)
      const w = word()
      return write(`items = items.map(copy of [${k}] named '${w}')`, (s) => {
        s.items = s.items.map((i: any, n: number) => (n === k ? { ...i, name: w } : i))
      })
    },
    () => {
      if (!items.length) return
      const k = at(items)
      return write(`items[${k}] = { ...items[${k}], done toggled }`, (s) => {
        s.items[k] = { ...s.items[k], done: !s.items[k].done }
      })
    },
    () => write(`items = items.map(copy)`, (s) => (s.items = s.items.map((i: any) => ({ ...i })))),
    () => {
      if (!items.length) return
      const k = at(items)
      const tag = `t${ids.next++}`
      return write(`items[${k}] = { ...items[${k}], tags: [...tags, '${tag}'] }`, (s) => {
        s.items[k] = { ...s.items[k], tags: [...s.items[k].tags, tag] }
      })
    },
    () => {
      if (!raw.picked) return
      const w = word()
      return write(`picked = { ...picked, name: '${w}' }`, (s) => (s.picked = { ...s.picked, name: w }))
    },
    () => {
      const g = r.int(raw.groups.length)
      const w = word()
      return write(`groups[${g}] = { ...groups[${g}], title: '${w}' }`, (s) => {
        s.groups[g] = { ...s.groups[g], title: w }
      })
    },
    () => (r.chance(0.3) ? write(`items = []`, (s) => (s.items = [])) : undefined),
    () => (r.chance(0.3) ? write(`items.length = 0`, (s) => (s.items.length = 0)) : undefined),
    () => {
      const item = fresh()
      const other = fresh()
      return write(`items = [#${item.id}, #${other.id}]`, (s) => (s.items = [item.make(), other.make()]))
    },
    () => write(`clearDone()`, (s) => s.clearDone()),
    () => write(`rename('!')`, (s) => s.rename('!')),
    // The picked object.
    () => {
      if (!items.length) return
      const k = at(items)
      return write(`picked = items[${k}]`, (s) => (s.picked = s.items[k]))
    },
    () => {
      if (!fav.length) return
      const k = at(fav)
      return write(`picked = fav[${k}]`, (s) => (s.picked = s.fav[k]))
    },
    () => write(`picked = null`, (s) => (s.picked = null)),
    () => {
      const item = fresh()
      return write(`picked = #${item.id}, from outside`, (s) => (s.picked = item.make()))
    },
    () => {
      if (!raw.picked) return
      const w = word()
      return write(`picked.name = '${w}'`, (s) => (s.picked.name = w))
    },
    () => (raw.picked ? write(`picked.done toggled`, (s) => (s.picked.done = !s.picked.done)) : undefined),
    () => {
      if (!raw.picked) return
      const w = word()
      return write(`picked.more.city = '${w}'`, (s) => (s.picked.more.city = w))
    },
    () => {
      if (!raw.picked) return
      const tag = `t${ids.next++}`
      return write(`picked.tags.push('${tag}')`, (s) => s.picked.tags.push(tag))
    },
    // The second list, which shares rows with the first.
    () => {
      const free = items.map((_, k) => k).filter((k) => !has(fav, items[k]))
      if (!free.length || fav.length >= 5) return
      const k = r.pick(free)
      return write(`fav.push(items[${k}])`, (s) => s.fav.push(s.items[k]))
    },
    () => {
      if (!fav.length) return
      const k = at(fav)
      return write(`fav.splice(${k}, 1)`, (s) => s.fav.splice(k, 1))
    },
    () => write(`fav = items.filter(done)`, (s) => (s.fav = s.items.filter((i: any) => i.done))),
    () => write(`fav = items.slice(0, 2)`, (s) => (s.fav = s.items.slice(0, 2))),
    () => {
      if (!fav.length) return
      const k = at(fav)
      const w = word()
      return write(`fav[${k}].name = '${w}'`, (s) => (s.fav[k].name = w))
    },
    () => {
      if (!fav.length) return
      const k = at(fav)
      return write(`fav[${k}].done toggled`, (s) => (s.fav[k].done = !s.fav[k].done))
    },
    () => write(`fav.reverse()`, (s) => s.fav.reverse()),
    () => (r.chance(0.4) ? write(`fav = []`, (s) => (s.fav = [])) : undefined),
    () => {
      if (raw.picked === null || has(fav, raw.picked) || fav.length >= 5) return
      return write(`fav.push(picked)`, (s) => s.fav.push(s.picked))
    },
    // Groups, whose members can be in more than one.
    () => {
      const g = at(groups)
      if (groups[g].members.length >= 4) return
      const id = ids.next++
      return write(`groups[${g}].members.push(#${id})`, (s) => s.groups[g].members.push({ id, name: `m${id}` }))
    },
    () => {
      const g = at(groups)
      const to = 1 - g
      const from: any[] = groups[g].members
      const free = from.map((_, k) => k).filter((k) => !has(groups[to].members, from[k]))
      if (!free.length || groups[to].members.length >= 4) return
      const k = r.pick(free)
      return write(`groups[${to}].members.push(groups[${g}].members[${k}])`, (s) =>
        s.groups[to].members.push(s.groups[g].members[k]),
      )
    },
    () => {
      const g = at(groups)
      if (!groups[g].members.length) return
      const k = at(groups[g].members)
      const w = word()
      return write(`groups[${g}].members[${k}].name = '${w}'`, (s) => (s.groups[g].members[k].name = w))
    },
    () => {
      const g = at(groups)
      if (!groups[g].members.length) return
      const k = at(groups[g].members)
      return write(`groups[${g}].members.splice(${k}, 1)`, (s) => s.groups[g].members.splice(k, 1))
    },
    () => write(`groups.reverse()`, (s) => s.groups.reverse()),
    () => write(`groups = [groups[1], groups[0]]`, (s) => (s.groups = [s.groups[1], s.groups[0]])),
    () => {
      const g = at(groups)
      const w = word()
      return write(`groups[${g}].title = '${w}'`, (s) => (s.groups[g].title = w))
    },
    () => {
      const g = at(groups)
      return write(
        `groups[${g}].members = its members, reversed`,
        (s) => (s.groups[g].members = s.groups[g].members.slice().reverse()),
      )
    },
    () => {
      const g = at(groups)
      return write(`groups[${g}].members.reverse()`, (s) => s.groups[g].members.reverse())
    },
    // Several things done to one list by one piece of code, before the page
    // is brought up to date.
    () => {
      if (!items.length) return
      const k = at(items)
      const j = r.int(items.length)
      const w = word()
      return write(`items[${k}] out, named '${w}', in again at ${j}`, (s) => {
        const [held] = s.items.splice(k, 1)
        held.name = w
        s.items.splice(j, 0, held)
      })
    },
    () => {
      if (items.length < 2) return
      const a = at(items)
      const b = (a + 1 + r.int(items.length - 1)) % items.length
      const w = word()
      return write(`items[${a}] and items[${b}] exchanged, one named '${w}' on the way`, (s) => {
        const held = s.items[a]
        s.items[a] = s.items[b]
        held.name = w
        s.items[b] = held
      })
    },
    () => {
      if (items.length < 2) return
      const k = at(items)
      const j = r.int(items.length - 1)
      return write(`items.splice(${k}, 1), then items.splice(${j}, 1)`, (s) => {
        s.items.splice(k, 1)
        s.items.splice(j, 1)
      })
    },
    () => {
      if (items.length < 2) return
      return write(`items.shift(), then items.pop()`, (s) => {
        s.items.shift()
        s.items.pop()
      })
    },
    () => {
      if (!items.length) return
      const k = at(items)
      const id = ids.next++
      return write(`items.splice(${k}, 1), then that row gets the key ${id}`, (s) => {
        const [gone] = s.items.splice(k, 1)
        gone.id = id
      })
    },
    () => {
      if (!items.length || fav.length >= 5) return
      const free = items.map((_, k) => k).filter((k) => !has(fav, items[k]))
      if (!free.length) return
      const k = r.pick(free)
      const w = word()
      return write(`items[${k}] out, to fav, then named '${w}'`, (s) => {
        const [held] = s.items.splice(k, 1)
        s.fav.push(held)
        held.name = w
      })
    },
    () => {
      const g = at(groups)
      const members: any[] = groups[g].members
      if (!members.length) return
      const k = at(members)
      const j = r.int(members.length)
      const w = word()
      return write(`groups[${g}].members[${k}] out, named '${w}', in again at ${j}`, (s) => {
        const [held] = s.groups[g].members.splice(k, 1)
        held.name = w
        s.groups[g].members.splice(j, 0, held)
      })
    },
    () => {
      const g = at(groups)
      if (groups[g].members.length < 2) return
      return write(`groups[${g}].members.shift(), then pop()`, (s) => {
        s.groups[g].members.shift()
        s.groups[g].members.pop()
      })
    },
    () => {
      const g = at(groups)
      const to = 1 - g
      const from: any[] = groups[g].members
      const free = from.map((_, k) => k).filter((k) => !has(groups[to].members, from[k]))
      if (!free.length || groups[to].members.length >= 4) return
      const k = r.pick(free)
      const w = word()
      return write(`groups[${g}].members[${k}] out, named '${w}', to groups[${to}]`, (s) => {
        const [held] = s.groups[g].members.splice(k, 1)
        held.name = w
        s.groups[to].members.push(held)
      })
    },
    () => {
      if (!pairs.length) return
      const k = at(pairs)
      const n = r.int(6)
      return write(`pairs[${k}] out, its number ${n}, in again at the end`, (s) => {
        const [held] = s.pairs.splice(k, 1)
        held[1] = n
        s.pairs.push(held)
      })
    },
    // Rows that are arrays.
    () => {
      if (!pairs.length) return
      const k = at(pairs)
      const n = r.int(6)
      return write(`pairs[${k}][1] = ${n}`, (s) => (s.pairs[k][1] = n))
    },
    () => {
      if (!pairs.length) return
      const k = at(pairs)
      const n = r.int(6)
      const key = pairs[k][0]
      return write(`pairs[${k}] = ['${key}', ${n}]`, (s) => (s.pairs[k] = [key, n]))
    },
    () => {
      if (pairs.length >= 5) return
      const key = `p${ids.next++}`
      const n = r.int(6)
      return write(`pairs.push(['${key}', ${n}])`, (s) => s.pairs.push([key, n]))
    },
    () => {
      if (!pairs.length) return
      const k = at(pairs)
      return write(`pairs.splice(${k}, 1)`, (s) => s.pairs.splice(k, 1))
    },
    () => write(`pairs.reverse()`, (s) => s.pairs.reverse()),
  ]
  for (;;) {
    const made = r.pick(makers)()
    if (made) return made
  }
}
