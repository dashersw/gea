import { describe } from './store-helpers'

/**
 * True for a class constructor, which store proxies must return unbound:
 * binding one would break identity (`store.view === Home`) and drop its
 * static members. Shared by the runtime `Store` and the compiled store bases.
 */
export function isClassConstructorValue(fn: unknown): boolean {
  if (typeof fn !== 'function') return false
  // The dev HMR component proxy must report its own `prototype` as writable,
  // so test the class it forwards to: `prototype.constructor`.
  try {
    // A function whose `prototype` was put anew has the constructor of
    // another: that one says nothing of the function.
    const proto = (fn as { prototype?: { constructor?: { prototype?: unknown } } }).prototype
    const owner = proto?.constructor
    return describe(proto && owner?.prototype === proto ? owner : fn, 'prototype')?.writable === false
  } catch {
    return true
  }
}
