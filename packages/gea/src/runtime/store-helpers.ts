import type { Change } from '../store'
import { GEA_PROXY_RAW } from './symbols'

/** One subscription table covers all fields of the concrete store S. */
export type Handler<S> = (value: S[keyof S], changes: Change[]) => void

/** Unwrap a proxy value to its raw target, preserving whatever type it was. */
export function rawValue<V>(v: V): V {
  const rawTarget = v && (v as unknown as Record<symbol, unknown>)[GEA_PROXY_RAW]
  return (rawTarget as V) || v
}

/** True for an object: what can hold a key, and is no function. */
export function isObject(value: unknown): value is object {
  return !!value && typeof value === 'object'
}

// Functions of the language that the runtime calls in many places, each
// under a name that a build can shorten.
export const isArray = Array.isArray
export const describe = Reflect.getOwnPropertyDescriptor
export const ownKeys = Reflect.ownKeys
export const protoOf = Object.getPrototypeOf
export const define = Object.defineProperty
export const extensible = Object.isExtensible
export const keysOf = Object.keys
export const namesOf = Object.getOwnPropertyNames
export const is = Object.is

/**
 * `value` itself, or for an array that holds proxies of a store a copy with
 * the objects themselves: `other.list = store.items.slice(0, 2)` keeps the
 * rows, as `push` and an assignment to an index do.
 */
export function withoutProxies<V>(value: V): V {
  return isArray(value) && value.some(handedOut) ? (value.map(behind) as V) : value
}

// Only the value a store hands out for an object has that object behind it.
const handedOut = (item: unknown): boolean => behind(item) !== item

/** True when `key` is a key of `obj` itself. */
export function owns(obj: object, key: PropertyKey): boolean {
  return Object.prototype.hasOwnProperty.call(obj, key)
}

/** True when `b` written over `a` is no change. NaN is NaN. */
export function same(a: unknown, b: unknown): boolean {
  return a === b || (a !== a && b !== b)
}

/** True for a plain object or an array: what a store hands out a value of its own for. */
export function plain(v: unknown): boolean {
  if (!v || typeof v !== 'object') return false
  const proto = protoOf(v)
  return proto === Object.prototype || proto === null || isArray(v)
}

// See `page`: the compiler puts the answer in place of the name, so it is named where it is asked.
declare const __GEA_HELD__: unknown

/** Answered with true by the value a store hands out for a Map, Set or Date that takes no new property. */
export const CLOSED: unique symbol = Symbol()

/**
 * The object behind the value a store hands out for it, or `v` itself: a
 * plain object, an array, or a Map, Set or Date that takes no new property.
 * A store is no such object: it stays the proxy that tracks it.
 */
export function behind<V>(v: V): V {
  // Nothing that is not such a value answers to that: no check of what `v` is comes first.
  const raw = v && ((v as Record<symbol, unknown>)[GEA_PROXY_RAW] as V | undefined)
  return raw &&
    (plain(raw) ||
      // Only the part for a Map, a Set or a Date answers to that: see `held-objects`.
      ((typeof __GEA_HELD__ === 'undefined' || !!__GEA_HELD__) && (v as Record<symbol, unknown>)[CLOSED]))
    ? raw
    : v
}

/**
 * A copy of `obj` that takes any key and lets every key be written and
 * redefined: what a store makes its stand-in over where it cannot make it
 * over `obj` itself. See `values`.
 */
export function looseCopy<T extends object>(obj: T): T {
  if (isArray(obj)) return obj.slice() as unknown as T
  const own = Object.getOwnPropertyDescriptors(obj) as Record<PropertyKey, PropertyDescriptor>
  for (const key of ownKeys(own)) {
    const descriptor = own[key]
    descriptor.configurable = true
    if ('value' in descriptor) descriptor.writable = true
  }
  return Object.create(protoOf(obj), own)
}

export function hidden<O extends object, V>(target: O, key: symbol, value: V): void {
  define(target, key, { value, writable: true, configurable: true })
}
