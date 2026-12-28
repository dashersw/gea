import type { Change } from '../store'

// Dirty markers shared by the store and compiler-emitted keyed-list kernels.
// These stay on Symbol.for because store modules and compiled component modules
// can be evaluated through different Vite module instances during tests/dev.
const _DIRTY: unique symbol = Symbol.for('gea.d.dirty') as any
const _DIRTY_PROPS: unique symbol = Symbol.for('gea.d.dirtyProps') as any

export { _DIRTY as GEA_DIRTY, _DIRTY_PROPS as GEA_DIRTY_PROPS }

type Marked = { [_DIRTY]?: boolean | number; [_DIRTY_PROPS]?: Set<PropertyKey> }

/**
 * `row` was written to since a list last showed it, in `field` when that is
 * known. An object that takes no new property takes no mark: a frozen row, or
 * a sealed one. A list shows such a row again every time it looks at it.
 */
export function markRow(row: object, field?: PropertyKey): void {
  const marked = row as Marked
  if (marked[_DIRTY] === undefined && !Object.isExtensible(row)) return
  try {
    marked[_DIRTY] = true
    if (field !== undefined) (marked[_DIRTY_PROPS] ??= new Set()).add(field)
  } catch {
    // A row that was frozen after it was marked keeps the mark it has.
  }
}

/** True when a list has to show `row` again. */
export function rowChanged(row: object): boolean {
  return !!(row as Marked)[_DIRTY] || !Object.isExtensible(row)
}

/** A list shows `row` as it stands now. `first`: it was not shown before, and gets its mark to be. */
export function rowShown(row: object, first?: boolean): void {
  if ((first || (row as Marked)[_DIRTY]) && Object.isExtensible(row)) (row as Marked)[_DIRTY] = false
  ;(row as Marked)[_DIRTY_PROPS]?.clear()
}

// Non-inlined lists still consume field names. Rebuild them only on this
// fallback path, once per subscriber, from the immutable change records.
export function prepareDirtyFields(changes?: Change[]): void {
  if (!changes) return
  for (const change of changes) {
    if (!change.row || change.field === undefined) continue
    markRow(change.row, change.field)
  }
}
