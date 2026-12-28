import assert from 'node:assert/strict'
import test from 'node:test'
import { keepsCollection } from '../src/keeps-collection.ts'

// A build carries the part of the runtime for a Map, a Set or a Date only
// where a module makes one that a store can come to keep. One that is used
// up where it stands goes nowhere.

const usedUp: Record<string, string> = {
  'a method called on it': `export const today = () => new Date().toISOString().slice(0, 10)`,
  'a property read from it': `export const count = (ids: string[]) => new Set(ids).size`,
  'one spread into an array': `export const unique = (ids: string[]) => [...new Set(ids)]`,
  'one read by Array.from': `export const unique = (ids: string[]) => Array.from(new Set(ids))`,
  'one that is iterated': `export function each(ids: string[], fn: (id: string) => void) { for (const id of new Set(ids)) fn(id) }`,
  'one that is compared': `export const late = (due: string) => new Date(due) < new Date()`,
  'one turned to a string': 'export const label = (at: number) => `at ${new Date(at)}`',
  'a local that is only read': `export function ago(iso: string) {
    const then = new Date(iso)
    const now = new Date()
    return now.getTime() - then.getTime() > 1000 ? then.toLocaleDateString() : 'now'
  }`,
  'a local that is written to and read': `export function degrees(edges: [string, string][]) {
    const seen = new Map<string, number>()
    for (const [from] of edges) seen.set(from, (seen.get(from) ?? 0) + 1)
    return [...seen.values()]
  }`,
  'a local written to by the callback of forEach': `export function all(lists: string[][]) {
    const seen = new Set<string>()
    for (const list of lists) list.forEach((id) => seen.add(id))
    return [...seen]
  }`,
  'a local read inside a function': `export function has(ids: string[]) {
    const all = new Set(ids)
    return (id: string) => all.has(id)
  }`,
  'a local copied by another of its kind': `const START = new Date()
    export function later() { const d = new Date(START); d.setDate(d.getDate() + 1); return d.toISOString() }`,
  'one whose type is said': `export const year = (iso: string) => (new Date(iso) as Date).getFullYear()`,
  'one in an element': `export const When = ({ at }) => <time>{new Date(at).toLocaleString()}</time>`,
  'a callback of forEach that takes two': `export function sum(m: [string, number][]) {
    let n = 0
    new Map(m).forEach((value, key) => { n += value + key.length })
    return n
  }`,
}

const kept: Record<string, string> = {
  'one that is returned': `export const index = (rows: any[]) => new Map(rows.map((row) => [row.id, row]))`,
  'one in a field': `export class Model { chosen = new Set<string>() }`,
  'one that is assigned': `export function fill(store: any) { store.at = new Date() }`,
  'one given to a function': `export function fill(store: any) { store.put(new Map()) }`,
  'one in an object': `export const row = () => ({ at: new Date() })`,
  'one in an array': `export const rows = () => [new Date()]`,
  'a local that is returned': `export function tags() { const all = new Set<string>(); all.add('a'); return all }`,
  'a local given to a function': `export function fill(store: any) { const now = new Date(); store.put(now) }`,
  'a local that is exported': `export const cache = new Map()`,
  'a local exported under its name': `const cache = new Map()\nexport { cache }`,
  'a local that is assigned again': `export function pick(a: boolean) { let d = new Date(); d = a ? d : new Date(0); return d.getTime() }`,
  'what an arrow function gives back': `export const tag = (all: Set<string>) => (id: string) => new Set(all).add(id)`,
  'what set gives': `export const one = () => new Map().set('a', 1)`,
  'what add gives, kept in a local that is returned': `export function one() { const s = new Set().add(1); return s }`,
  'what union gives': `export const both = (a: number[], b: number[]) => new Set(a).union(new Set(b))`,
  'what Map.groupBy gives': `export const groups = (rows: any[]) => Map.groupBy(rows, (row) => row.kind)`,
  'a callback of forEach that takes the collection': `export function keep(store: any) { new Set([1]).forEach((a, b, all) => store.put(all)) }`,
  'a callback of forEach that is named': `export function keep(fn: any) { new Set([1]).forEach(fn) }`,
  'a method named by an expression': `export const call = (name: string) => new Map()[name]()`,
  'a class of them': `export class Tags extends Set<string> {}`,
  'a copy of anything': `export const copy = (value: unknown) => structuredClone(value)`,
  'a module that cannot be read': `export const = new Date(`,
}

for (const [what, source] of Object.entries(usedUp)) {
  test(`${what} is used up where it stands`, () => assert.equal(keepsCollection(source), false))
}

for (const [what, source] of Object.entries(kept)) {
  test(`${what} can come to be in a store`, () => assert.equal(keepsCollection(source), true))
}

test('what set gives goes nowhere when nothing takes it', () => {
  assert.equal(keepsCollection(`export function count() { const m = new Map(); m.set('a', 1); return m.size }`), false)
  assert.equal(keepsCollection(`export const size = () => new Map().set('a', 1).set('b', 2).size`), false)
})
