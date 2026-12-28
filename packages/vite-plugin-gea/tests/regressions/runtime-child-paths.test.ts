import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { generate, t } from '../../src/utils/babel-interop.ts'
import { emitWalkExpr } from '../../src/closure-codegen/utils/dom-walk.ts'
import { extractWalkAndKindsFromExpr } from '../../src/closure-codegen/keyed-list/keyed-list-walks.ts'
import { KINDS, runScenario, type Scenario } from '../helpers/live-page'

// The compiler reaches a place in a template through the children above it:
// the first child, a sibling of the first for one of the next few, and the
// list of children for one further on. These pages have something to show at
// each of them, in a template and in the rows of a list, and after every
// change the page must equal a first render of the same state.

const written = (walk: number[]) => generate(emitWalkExpr(t.identifier('root'), walk)).code

describe('the path to a child', () => {
  it('goes through the first child and its siblings for the first few', () => {
    assert.equal(written([0]), 'root.firstChild')
    assert.equal(written([1]), 'root.firstChild.nextSibling')
    assert.equal(written([3]), 'root.firstChild.nextSibling.nextSibling.nextSibling')
    assert.equal(written([2, 0, 1]), 'root.firstChild.nextSibling.nextSibling.firstChild.firstChild.nextSibling')
  })

  it('goes through the list of children for one further on', () => {
    assert.equal(written([4]), 'root.childNodes[4]')
    assert.equal(written([1, 7, 0]), 'root.firstChild.nextSibling.childNodes[7].firstChild')
  })

  it('is read back as the indexes it was written from', () => {
    for (const walk of [[0], [1], [2], [3], [4], [9], [0, 2, 0], [2, 5, 1, 0], [3, 3], [7, 1], [1, 1, 1, 1]]) {
      assert.deepEqual(extractWalkAndKindsFromExpr(emitWalkExpr(t.identifier('root'), walk))?.walk, walk)
    }
  })

  it('is no path when a sibling is not reached from a first child', () => {
    const before = t.memberExpression(t.identifier('root'), t.identifier('nextSibling'))
    assert.equal(extractWalkAndKindsFromExpr(before), null)
  })
})

const row = (id: number) => ({ id, a: `a${id}`, b: `b${id}`, c: `c${id}`, d: `d${id}`, e: `e${id}`, f: `f${id}` })

const state = () => ({ rows: [row(1), row(2), row(3)], a: 'a', b: 'b', c: 'c', d: 'd', e: 'e', f: 'f' })

type Row = ReturnType<typeof row>

const six = (r: Row) => `<i>${r.a}</i><b>${r.b}</b><u>${r.c}</u><s>${r.d}</s><em>${r.e}</em><span>${r.f}</span>`
const sixRows = (...rows: Row[]) => `<ul>${rows.map((r) => `<li>${six(r)}</li>`).join('')}</ul>`

const among = (r: Row) => `${r.a}<b>x</b>${r.b}<b>y</b>${r.c}<b>z</b>${r.d}<b>w</b>${r.e}`
const amongRows = (...rows: Row[]) => `<ul>${rows.map((r) => `<li>${among(r)}</li>`).join('')}</ul>`

const deep = (r: Row) =>
  `<i>x</i><p><i>y</i><b>${r.a}</b><u>${r.b}</u></p><p><i>z</i><i>z</i><i>z</i><i>z</i><b>${r.c}</b><u>${r.d}</u></p>`
const deepRows = (...rows: Row[]) => `<ul>${rows.map((r) => `<li>${deep(r)}</li>`).join('')}</ul>`

const scenarios: Scenario[] = [
  {
    name: 'a value in each of six children of a template',
    state,
    jsx: `<div><i>{store.a}</i><b>{store.b}</b><u>{store.c}</u><s>{store.d}</s><em>{store.e}</em><span>{store.f}</span></div>`,
    first: `<div>${six({ id: 0, a: 'a', b: 'b', c: 'c', d: 'd', e: 'e', f: 'f' })}</div>`,
    steps: [
      [(s) => (s.store.a = 'A'), `<div>${six({ id: 0, a: 'A', b: 'b', c: 'c', d: 'd', e: 'e', f: 'f' })}</div>`],
      [(s) => (s.store.b = 'B'), `<div>${six({ id: 0, a: 'A', b: 'B', c: 'c', d: 'd', e: 'e', f: 'f' })}</div>`],
      [(s) => (s.store.d = 'D'), `<div>${six({ id: 0, a: 'A', b: 'B', c: 'c', d: 'D', e: 'e', f: 'f' })}</div>`],
      [(s) => (s.store.e = 'E'), `<div>${six({ id: 0, a: 'A', b: 'B', c: 'c', d: 'D', e: 'E', f: 'f' })}</div>`],
      [(s) => (s.store.f = 'F'), `<div>${six({ id: 0, a: 'A', b: 'B', c: 'c', d: 'D', e: 'E', f: 'F' })}</div>`],
      [(s) => (s.store.c = 'C'), `<div>${six({ id: 0, a: 'A', b: 'B', c: 'C', d: 'D', e: 'E', f: 'F' })}</div>`],
    ],
  },
  {
    name: 'a value in each of six children of a row',
    state,
    jsx: `<ul>{store.rows.map((r) => <li key={r.id}><i>{r.a}</i><b>{r.b}</b><u>{r.c}</u><s>{r.d}</s><em>{r.e}</em><span>{r.f}</span></li>)}</ul>`,
    first: sixRows(row(1), row(2), row(3)),
    steps: [
      [(s) => (s.store.rows[0].b = 'B'), sixRows({ ...row(1), b: 'B' }, row(2), row(3))],
      [(s) => (s.store.rows[1].d = 'D'), sixRows({ ...row(1), b: 'B' }, { ...row(2), d: 'D' }, row(3))],
      [(s) => (s.store.rows[2].e = 'E'), sixRows({ ...row(1), b: 'B' }, { ...row(2), d: 'D' }, { ...row(3), e: 'E' })],
      [
        (s) => (s.store.rows[2].f = 'F'),
        sixRows({ ...row(1), b: 'B' }, { ...row(2), d: 'D' }, { ...row(3), e: 'E', f: 'F' }),
      ],
      [
        (s) => s.store.rows.push(row(4)),
        sixRows({ ...row(1), b: 'B' }, { ...row(2), d: 'D' }, { ...row(3), e: 'E', f: 'F' }, row(4)),
      ],
      [
        (s) => (s.store.rows[3].c = 'C'),
        sixRows({ ...row(1), b: 'B' }, { ...row(2), d: 'D' }, { ...row(3), e: 'E', f: 'F' }, { ...row(4), c: 'C' }),
      ],
      [(s) => (s.store.rows = [row(5), row(6)]), sixRows(row(5), row(6))],
      [(s) => (s.store.rows[1].a = 'A'), sixRows(row(5), { ...row(6), a: 'A' })],
    ],
  },
  {
    name: 'values among the elements of a row',
    state,
    jsx: `<ul>{store.rows.map((r) => <li key={r.id}>{r.a}<b>x</b>{r.b}<b>y</b>{r.c}<b>z</b>{r.d}<b>w</b>{r.e}</li>)}</ul>`,
    first: amongRows(row(1), row(2), row(3)),
    steps: [
      [(s) => (s.store.rows[0].a = 'A'), amongRows({ ...row(1), a: 'A' }, row(2), row(3))],
      [(s) => (s.store.rows[0].b = 'B'), amongRows({ ...row(1), a: 'A', b: 'B' }, row(2), row(3))],
      [(s) => (s.store.rows[1].c = 'C'), amongRows({ ...row(1), a: 'A', b: 'B' }, { ...row(2), c: 'C' }, row(3))],
      [
        (s) => (s.store.rows[2].d = 'D'),
        amongRows({ ...row(1), a: 'A', b: 'B' }, { ...row(2), c: 'C' }, { ...row(3), d: 'D' }),
      ],
      [
        (s) => (s.store.rows[2].e = 'E'),
        amongRows({ ...row(1), a: 'A', b: 'B' }, { ...row(2), c: 'C' }, { ...row(3), d: 'D', e: 'E' }),
      ],
      [
        (s) => s.store.rows.reverse(),
        amongRows({ ...row(3), d: 'D', e: 'E' }, { ...row(2), c: 'C' }, { ...row(1), a: 'A', b: 'B' }),
      ],
    ],
  },
  {
    name: 'values in the children of the children of a row',
    state,
    jsx: `<ul>{store.rows.map((r) => <li key={r.id}><i>x</i><p><i>y</i><b>{r.a}</b><u>{r.b}</u></p><p><i>z</i><i>z</i><i>z</i><i>z</i><b>{r.c}</b><u>{r.d}</u></p></li>)}</ul>`,
    first: deepRows(row(1), row(2), row(3)),
    steps: [
      [(s) => (s.store.rows[0].a = 'A'), deepRows({ ...row(1), a: 'A' }, row(2), row(3))],
      [(s) => (s.store.rows[1].b = 'B'), deepRows({ ...row(1), a: 'A' }, { ...row(2), b: 'B' }, row(3))],
      [(s) => (s.store.rows[2].c = 'C'), deepRows({ ...row(1), a: 'A' }, { ...row(2), b: 'B' }, { ...row(3), c: 'C' })],
      [
        (s) => (s.store.rows[2].d = 'D'),
        deepRows({ ...row(1), a: 'A' }, { ...row(2), b: 'B' }, { ...row(3), c: 'C', d: 'D' }),
      ],
      [(s) => s.store.rows.splice(1, 1), deepRows({ ...row(1), a: 'A' }, { ...row(3), c: 'C', d: 'D' })],
      [(s) => (s.store.rows[1].a = 'Z'), deepRows({ ...row(1), a: 'A' }, { ...row(3), a: 'Z', c: 'C', d: 'D' })],
    ],
  },
]

for (const kind of KINDS) {
  describe(`something to show at each child, with ${kind}`, () => {
    for (const scenario of scenarios) it(scenario.name, () => runScenario(scenario, kind))
  })
}
