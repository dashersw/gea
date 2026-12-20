import type { Change } from '../store'

// Dirty markers shared by the store and compiler-emitted keyed-list kernels.
// These stay on Symbol.for because store modules and compiled component modules
// can be evaluated through different Vite module instances during tests/dev.
const _DIRTY: unique symbol = Symbol.for('gea.d.dirty') as any
const _DIRTY_PROPS: unique symbol = Symbol.for('gea.d.dirtyProps') as any

export { _DIRTY as GEA_DIRTY, _DIRTY_PROPS as GEA_DIRTY_PROPS }

// Non-inlined lists still consume field names. Rebuild them only on this
// fallback path, once per subscriber, from the immutable change records.
export function prepareDirtyFields(changes?: Change[]): void {
  if (!changes) return
  for (const change of changes) {
    if (!change.row || change.field === undefined) continue
    const row = change.row as { [_DIRTY]?: boolean; [_DIRTY_PROPS]?: Set<PropertyKey> }
    row[_DIRTY] = true
    ;(row[_DIRTY_PROPS] ??= new Set()).add(change.field)
  }
}
