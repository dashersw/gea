import { rawValue } from './store-helpers'

type Match<T> = (row: T) => unknown

/**
 * A compiled equality lookup only needs a reactive reference for the
 * matching row. Reading the list through the store has already tracked
 * the property. Read the match through the original array so mutations
 * and reference comparisons behave exactly like Array.prototype.find.
 */
export function findStoreRow<T>(list: T[], match: Match<T>, indexOnly?: false): T | undefined
export function findStoreRow<T>(list: T[], match: Match<T>, indexOnly: true): number
export function findStoreRow<T>(list: T[], match: Match<T>, indexOnly?: boolean): T | number | undefined {
  const name = indexOnly ? 'findIndex' : 'find'
  const method = list[name]
  if (method !== Array.prototype[name]) return Reflect.apply(method, list, [match])
  const index = Array.prototype.findIndex.call(rawValue(list), match)
  return indexOnly ? index : index < 0 ? undefined : list[index]
}

// A custom method must run on the public array. Checking the descriptors
// keeps accessors from being evaluated twice and preserves Array species.
function filterInput<T>(list: T[]): T[] | undefined {
  const rows = rawValue(list)
  const own = Object.prototype.hasOwnProperty
  if (Object.getPrototypeOf(rows) === Array.prototype && !own.call(rows, 'filter') && !own.call(rows, 'constructor'))
    return rows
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
  for (let i = 0, length = rows.length; i < length; i++) {
    // Array.prototype.filter skips holes, including deleted entries.
    if (i in rows && match(rows[i])) count++
  }
  return count
}
