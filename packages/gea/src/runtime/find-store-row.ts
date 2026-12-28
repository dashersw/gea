import { owns, rawValue } from './store-helpers'
import { isTracking } from './with-tracking'

type Match<T> = (row: T) => unknown

const arrays = Array.prototype

/**
 * A compiled equality lookup only needs the value a store hands out for the
 * matching row. Outside a binding the match reads the rows themselves, so
 * mutations and reference comparisons behave exactly like
 * Array.prototype.find. Inside a binding it reads them through the store:
 * what the match read of each row is what the binding depends on.
 */
export function findStoreRow<T>(list: T[], match: Match<T>, indexOnly?: false): T | undefined
export function findStoreRow<T>(list: T[], match: Match<T>, indexOnly: true): number
export function findStoreRow<T>(list: T[], match: Match<T>, indexOnly?: boolean): T | number | undefined {
  const name = indexOnly ? 'findIndex' : 'find'
  const method = list[name]
  if (method !== arrays[name] || isTracking()) return method.call(list, match)
  const index = arrays.findIndex.call(rawValue(list), match)
  return indexOnly ? index : index < 0 ? undefined : list[index]
}

// A custom method must run on the public array. Checking the descriptors
// keeps accessors from being evaluated twice and preserves Array species.
function filterInput<T>(list: T[]): T[] | undefined {
  // A binding depends on what the match reads of each row.
  if (isTracking()) return
  const rows = rawValue(list)
  if (Object.getPrototypeOf(rows) === arrays && !owns(rows, 'filter') && !owns(rows, 'constructor')) return rows
}

/** The result is assigned immediately to a field that unwraps its rows. */
export function filterStoreRows<T>(list: T[], match: Match<T>): T[] {
  return (filterInput(list) || list).filter(match)
}

/** A filtered count needs neither a result array nor a wrapped row. */
export function countStoreRows<T>(list: T[], match: Match<T>): number {
  const rows = filterInput(list)
  if (!rows) return list.filter(match).length
  let count = 0
  // `forEach` skips holes, including deleted entries, as `filter` does.
  arrays.forEach.call(rows, (row: T) => {
    if (match(row)) count++
  })
  return count
}
